# Pending delivery architecture

## Resumed Session input targets (0.3 development)

Machine resume observes the existing native-open attestation before reporting
success, including when no fresh-creation operation is present. A runner webhook
alone does not establish an input target. Native construction or authentication
failure returns the startup owner's typed cause through the ordinary resume result.

Stop and Session archive do not discard retained Pending inputs. Stop withdraws
runtime execution; archive withdraws Session activation eligibility. Pending keeps
its queued or blocked custody until its ordinary acceptance, discard, or recovery
transition; unarchiving alone does not prove delivery.
A Stop on the Processes page writes no hold into the Session, and the owner of
the computer may not write into a guest's Session at all. The daemon therefore
gives up a start that was asked for before that Stop: its message says that the
Session wasn't started and can be sent again. Automatic ends by the Guard don't.
The person's own Stop of such a Session does write a hold, but this computer can't
read it. Their client therefore says `stopIntent: 'explicit_stop'` in the Stop it
sends to the computer, and the daemon gives the earlier start up in the same way.
Without that word (a restart, a cleanup, an older client) the start stays waiting.
With that word the daemon also marks what it keeps to run the Session again
(`keepScopedSessionStoppedByPerson`). A message from that person's Agent in another
of their Sessions on this computer reads the mark: a stopped Session waits, and the
Agent reads that its person stopped it; any other Session asks the Home for the start
with `resumeWhenAvailable: true`. The mark goes when the Session runs again. A Stop
pressed while this computer is off leaves no mark, so such a message starts the Session.

The App submits ordinary input for a scoped Session to Home, including input
that arrives while the Session starts. The Machine holds no sign-in of that
person, so only Home can ask it to start the Session again after a Stop, a crash
or a restart of the computer. The composer asks as the sender's **Automatic
resume after sending** setting says; the send Action asks whenever the Session
isn't running. The daemon runs the start that Home signed at the beginning again,
in the same Agent conversation. It leaves a living runner alone and waits for one
that is stopping. If the start fails, the person reads the cause beside their
waiting message. A message sent while the Guard stops such a Session, but the
composer still shows it as running, asks for no start: the daemon can't ask again
in that person's name, so the message stays queued with **Process when online**.
An API token's Send to a stopped Session is refused by the daemon before it opens the request, with
`requester_account_material_unavailable` and the
`session_runs_without_requester_sign_in` reason. An explicit Queue stays in
Pending and starts nothing.

A definite Machine refusal during resume-and-send settles the carried input as
failed through the existing Pending discard owner (`resume_failed`), for every
Agent. The nullable `deliveryFailure` column retains a closed, content-free
cause (`PendingDeliveryFailureCauseV1`: kind, codes and enums) independently of
reply observation. The column is plaintext beside an E2EE input, so the CLI
projects its local spawn detail with `projectPendingDeliveryFailureCauseV1`
and the route rejects anything else. The server projects it as `failure`;
the existing terminal storage bucket remains `discarded`, while the UI presents
this input as failed with its typed cause rather than as a user discard. Restore
clears the failure. CLI public send errors retain the full local detail in
`error.details.errorDetail`. Inputs already claimed by a
runner cannot be retired by this refusal. An earlier runner that is still ending or
can't be reached is no refusal: the input stays in Pending. Whenever a failed start
leaves the input there, the send result is `accepted` with `startFailure`, so the
sender hears that the message waits and why the Session did not start. Transport uncertainty and informational
deliveries retain their recoverable custody.

While an earlier runner still ends, a waiting message's start is answered "already
running". When that runner has ended, the daemon therefore checks whether a message
waits for a start of this Session, unless a Stop holds it. Only a reconnect checks all
Sessions: that costs several Home reads for each guest's Session. If that runner
was itself started for the message and ended without taking it, the daemon reports the
start as failed instead: the message shows it and can be sent again. After a planned
restart, or while the daemon goes down, the message keeps waiting for the next runner.

UI Pending input and CLI Session input prefer the Session's observed Machine over
the immutable Machine in its creation recipe. The creation recipe remains a
fallback when no observed Machine is available; explicit conflicting targets
still fail, and the server owns exact installation and input admission.
Deferred approval outcomes use this same Session-input path and the stable
`approval-result:<artifactId>` identity. Replaying a recorded outcome retries its
publication without executing the approved Action again. The decision answers
with its run record; delivery is a separate fact carried beside it as the
Session sender's own receipt (`delivery`: accepted, held on the Machine path,
refused with its typed code and sanitized cause, or outcome unknown). A refused
delivery never turns a recorded run into a failed decision, and the result stays
readable on the approval record.

When the asking Session's computer is away, or the app loses its connection before
the answer is sent, an answer given in the app to a signed Session request waits in
the Home's Pending queue as host input of the Account that decided. For a plugin
Ask run on another person's computer, the deciding App also sends the recorded
answer through Session input, even when the Agent's original Ask was unsigned.
This holds for a yes, a no and a withdrawal, and only when that Account also
asked. An answer for a
managed Machine first takes the Machine route, which wakes it; if that fails, the
Home starts the Machine for a stopped Session. Every other answer
keeps its Machine route and records the refusal, including an answer given in the
terminal CLI. Happier's edit and withdraw Actions
refuse a queued answer. A person can press **Send again** on the approval while its
receipt is refused or its outcome is unknown. That sends the recorded answer again
under the same identity and never runs the approved Action again; a copy that had
already arrived counts as delivered only when its text is the same.

An App can be closed right after an answer is saved. A finished request whose Session
waits for the answer and which holds no delivery receipt therefore offers the same
**Send again**; nothing is sent by itself. An approval that never started offers
**Retry**, which starts the saved approval through its execution claim, so it runs
once however many Apps press it. A request an App is running says only that: its
record can't tell a slow Action from an App that was closed. Two Apps that send the
same answer leave one message, also in an encrypted Session, where the Home cannot
compare the two copies.

## Composer send choices (0.3 development)

The existing-session composer's send button offers per-message choices on long
press (or right-click on web): **Steer now** when the current session can steer,
**Queue**, and **Send now (interrupt)**. Selecting a choice submits the current
draft through the existing submission owner, overriding saved send preferences
for that message. A normal tap keeps the saved behavior; dismissal preserves the
draft. Dictation, Stop, pending-message editing, routed messages, and armed Agent
or route continuations retain their own actions without this menu.

The saved behavior is one setting, **While the agent is working**: **Steer** (the
default), **Queue** or **Interrupt**. It is a view over the two stored keys
`sessionMessageSendMode` and `sessionBusySteerSendPolicy`, resolved and written by
`sessionBusySendBehavior.ts` in Protocol for both the settings page and Settings
Actions. With a Pending-capable CLI, `agent_queue` and `server_pending` take the
same Pending path, so they show as the same choice, and no stored pair changes how
a message is sent. An explicit per-message **Steer now** keeps its `steer_now`
action when the Session is inactive or offline. A `steer_if_active` row that cannot
steer the active turn shows the `steer_unavailable_waiting_for_turn` wait reason.
When an ordinary Session is ready for a foreground turn and tracked background
work is still active, a `steer_if_active` message can start the foreground turn
ahead of automatic inputs waiting for the background work to finish.
Automatic resume lives in its own **Inactive sessions** group.

Composer shortcuts in development source use the platform modifier: Command on
Apple platforms and Control elsewhere. Normal submit follows the saved delivery
preference. `Mod+Enter` selects the other noninterrupting action (steer when the
default queues; queue when the default steers). `Mod+Shift+Enter` explicitly
interrupts and sends. With no composer text or attachments, these two shortcuts
instead steer or interrupt-and-send the first queued row, respectively; they do
not replay history or create a new copy. An unavailable row or empty queue is a
no-op. Pending interrupt actions retain their confirmation, and failures leave
queued custody intact.

The send menu and hover/focus tooltip show the effective shortcuts, including
custom bindings. The existing persisted `composer.sendImmediate` command id now
names alternate send; `composer.sendPending` remains rebindable with no default,
and `composer.sendInterrupt` owns the new Shift binding. No settings format or
Pending wire shape changes. Explicit steering never selects interrupt as a fallback.

## Pending-message edit holds (0.3 development)

Ordinary **Queue for after turn** input remains unclaimed and editable while the
foreground turn is active. The host projects its existing turn and steering state
to the server claim owner, which defers ordinary enqueue until the foreground is
ready. A successful claim transfers custody and displays **Delivering**; editing
then becomes unavailable even before native acceptance is confirmed.

Opening a queued message for editing first admits an edit declaration through
the existing human-presence socket owner. That owner checks the Session's input
capability at admission and retains the admitted hold identity for that socket's
lifetime. Changes to visibility or typing do not renew or release the edit.
The presence projection withdraws its live hold when that person loses input
access, using the same current access decision as typing. Re-granting edit access
makes a retained declaration live again; it does not re-admit the declaration.
The composer writes `sessionPendingQueueHoldV1` metadata only when acquiring or
releasing the hold; a settled edit produces no metadata writes.

The existing Session socket observes the complete live hold identities through
human-presence snapshots. The provider-input consumer uses those facts for both
its active-turn pump and ordinary Pending drain. An admitted live edit blocks
even before its acquire metadata reaches another device. A queue containing a
retained hold waits for its first observation; ordinary queues without holds do
not wait for this observation.

The queue observer joins only its handshake-admitted Session's presence room
after final socket currentness, without a second database admission read. The
presence projection authorizes each outbound observation and uses its existing
failure recovery when a read is unavailable, including the first observation
after connect or reconnect. Unknown liveness remains unknown until that snapshot
arrives; a failure never becomes an empty live-hold list.

Release or socket disconnection publishes a replacement observation and wakes
the existing consumer directly, without a presence-triggered HTTP refresh. A
crashed editor's
retained metadata is not a live hold, and the old metadata expiry fields are not
liveness authority. Reconnection re-declares retained edits through admission;
there is no edit renewal timer, separate lease or hold store. Unsupported or
refused edit declarations do not acquire metadata holds. Only the Session queue
observer consumes the live hold identities; ordinary human viewers continue to
receive the viewer snapshot. This development contract follows the all-component
one-way 0.3 upgrade, not mixed 0.2/0.3 live-component support.

## Encrypted Account POST replay (0.3 development)

When the host replaces an encrypted Account request with its settled authority
envelope, Home keeps a digest of the original ciphertext and requested action
in Pending's existing request-equality record. The transcript carries that
record through delivery. An authorized retry of the original POST rejoins the
same local ID while Pending holds it and returns the existing message after
delivery with `didWrite: false` (`alreadyAccepted` to the caller). A changed
request under the same local ID returns `session_input_idempotency_conflict`.
Home compares opaque bytes and derives no plaintext equality from them.

For encrypted main-conversation input admitted by a Machine, the opaque tag
covers the authored input and its requested action. The delivery action can
depend on runtime activity when the input is first admitted. An exact replay
rejoins custody or returns the previously delivered outcome, with the original
delivery action retained. Home still checks the authenticated target and the
opaque tag. Older tags generated from an inactive-runtime delivery action can
conflict when they differ from the authored action. Home has no plaintext
evidence that would let it distinguish those historical requests.

## Follow-original replay (0.3 development)

Pending reads project `hostFollowInput` from the server-admitted Follow receipt,
beside the opaque input content. The UI admits that public original once and
uses its existing host-input recognition owner before request metadata settles
to authority. Authored request/provenance fields alone do not establish pending
host identity. The read projection exposes no private rule, permission or grant
witness and does not authorize delivery, wake, reply or ACK. Older responses
without the projection retain settled-authority recognition.

Queued host Follow input renders as a source notice rather than a person's
message bubble. Plainly queued or delivering updates from the same source fold
into one counted notice at the first row's position, with needs-you taking
precedence and the latest update chosen among equal states. Blocked, failed and
cancelling rows stay separate. This groups presentation only: every underlying
row keeps its identity, order and delivery custody. A needs-you Session notice
offers the existing source-opening action.

Protected `next_turn` Follow input remains informational context until a real
input starts native work; Resume alone does not turn it into a wake. A newly
admitted `wake` can start eligible idle work through the existing receiver and
resume owners. Retained context joins the dispatched prompt and settles only
when represented in its actual native acceptance, as described under
[UI settlement convergence](#ui-settlement-convergence-development).

An Account-issued Follow original is identified by its source Session, original
sequence, event and authenticated admission receipt. Its delivered content is
derived from that source event. After host admission freezes Pending custody,
a freshly authorized, matching replay rejoins the existing input as
`alreadyAccepted` (HTTP `didWrite: false`); it never replaces retained content, receipt, claim or
queue position, and does not prove provider acceptance or advance the source
frontier. Changed event, delivery intent, receipt or content mode still refuses.

Every replay of that frozen Pending row passes through its request-equality
owner. Plaintext must match the retained original plaintext digest, even after host settlement
replaces request metadata with protected authority. An encrypted retry carrying
an equality tag must match the retained tag. Account-issued encrypted Follow
originals carry no such tag on the Account HTTP route: fresh authorization and
the same canonical original identity permit only a no-op rejoin, including when
re-encryption produces different ciphertext. Home does not infer plaintext
equality from opaque bytes or store the retry's ciphertext. This identity-only
rule applies to frozen Account Follow custody; Machine-issued replay retains
its existing equality contract. No new proof field or route shape is required.

## Host retirement before dispatch (0.3 development)

Claiming an input transfers custody to the host; it does not prove native
dispatch. The Session client records the foreground prompt and steer effect
boundaries, including every original represented by a composed prompt. The
moment a runner begins retirement (termination signal or explicit stop, before
its runtime disposal starts), the client fences that boundary and settles only
claimed inputs that never crossed it as `host_retired_before_dispatch`; a
prompt still being prepared cannot dispatch while the runtime disposes, and
close repeats neither the fence nor the settlement. Native input still waiting
for host admission uses the same exact-input settlement when disposed.
A Session host that hands over to a newer one does the same for each of its
Sessions. A message that only waits for its next preparation doesn't keep the
old host: the new host gets it, and the rows behind it, from the Home. That
includes a message whose Session opened the Account with a key that another
Session of the host has since replaced. A message
the Agent got, or may have got, keeps the old host until its work ends.

A successor publisher returns only that proven pre-dispatch disposition to the
existing Pending queue, preserving its local id, content and requested action.
When the same runner reconnects, after a Home restart or a lost connection,
registration preserves the claims for inputs the runner still holds and has not
handed to its Agent: quiet context for the next natural input, and a message it
still prepares, for example while its computer's daemon is away. The runner
reports their exact local IDs from the same record that decides
`host_retired_before_dispatch`. Home checks those IDs against the main-Session
claims and leaves the matching rows in the runner's custody. Registration
neither sends nor acknowledges an input. The final admission check before
dispatch follows the same rule: if Home cannot be reached, the runner keeps the
input and checks again through its existing preparation recovery. Only an answer
from Home can refuse it. Every inherited claim without that evidence
remains `delivery_outcome_uncertain`. A late pre-dispatch settlement cannot
overwrite that uncertainty. Historical
`runtime_disposed_before_delivery` rows retain their existing behavior. A failed
close-time write supplies no replay proof, so replacement keeps the uncertainty
guard. This development correction requires the composed CLI/daemon replay on
the loaded runtime; source tests alone do not certify it.

When the computer reports that a runner ended and no other runner has the
Session, Home settles that runner's unproven claims in the same way, so the
person can choose at once and not only after another runner registers. A Session
that moved to another computer keeps its claims there.

Messages that no runner took yet go with their Session. When a runner on another
computer registers, after the usual check that this computer may run the Session,
Home names that computer in the admission of each of them. Sender, limits and
order stay the same. **Send as new** also names the Session's present computer.
Input for a background Run stays with the computer of that Run.

## Explicit actions during live settlement (0.3 development)

On an ordinary Machine-hosted Session claim, the current publisher can include
`acceptedCustodyLocalIds`, a subset of its existing `custodyLocalIds`. Each item
is an exact held input with observed provider acceptance and a live settlement.
Home can grant the next explicit action without considering that accepted item
an unresolved predecessor. Automatic delivery still waits for settlement, with
the existing native steer pipeline. The hint does not retire a Pending row.
Inherited or unknown claims, retained context and exact Run input use their
existing recovery. Older servers can ignore the optional field and rejoin the
held row; the publisher keeps its existing settlement without invoking it again.

The claim transaction blocks an input when the same local ID already identifies
different transcript content or a different transcript target. It keeps both
the committed transcript and the blocked Pending input, and publishes the
updated queue state. A reopened Home Cloud publisher retains the original
requester when it rejoins a claim. Only a fresh Home claim allows a vendor
dispatch.

The admission receipt also notes who asked for a start. That note can change
each time a person sends a waiting message again, so it isn't part of the
comparison with the receipt in the conversation. If Home still can't confirm a
claimed message, the runner gives it back as blocked: the person can send it
again or remove it. Later messages wait until then.

## First-input admission and storage failures (development)

Main-runner input is committed to the transcript at receiver admission, before
provider acceptance. This includes legacy input without protected admission
metadata; it retains its exact original content and does not acquire fabricated
permission authority. Execution Run input keeps its separate sidechain settlement.
Provider acceptance retires Pending custody. A provider input refusal before
acceptance can retain the original blocked input for explicit retry. The
transcript projection places those Pending controls at the user anchor, before
the corresponding failure. Home Cloud and Machine publishers carry available
typed provider diagnoses on the refused input through `runtimeIssueV1`. The
Pending read retains the delivery reason and exposes only the content-free
runtime issue. In 0.3 development, when the transition owner
confirms a native model apply refusal before prompt dispatch, the current runner
settles the exact primary Pending input via pre-dispatch rejection. Home retains
the original content and records `session_model_transition_apply_failed` for
the sender's exact result. Later Pending input becomes eligible at that
settlement. A daemon admission refusal with `team_credential_binding_not_current`
uses the same terminal rejection owner: the refused input remains visible as
failed, without holding the next input behind a blocked predecessor. The next
input still opens a fresh Team binding through ordinary admission. Generic
unavailable admission and ambiguous delivery keep their existing parked states.

In 0.3 development, a typed Team publication refusal during prompt startup also
uses that terminal path when the prompt-loop owner emits `rejected_before_effect`.
A publication refusal after native acceptance retains Pending effect uncertainty.
Both paths carry the existing safe `runtimeIssueV1` metadata projection into the
original failed reply; exact committed-input observation reads that same cause.
Private diagnostic prose and credential context do not enter reply custody.
Older daemons omitting the optional cause retain their existing settlement.

In 0.3 development, blocked custody invalidates an otherwise idle CLI Session
projection. The existing message-page reader accepts `projection=activity` for
main-session activity consumers. Its initial whole-session read snapshot includes
current primary Pending counts and the no-provider-effect blocked subset, plus a
page-bounded `pendingOwnsTranscript` fact for each provisional committed twin.
Scoped and backward context pages need only those page-local custody facts and
skip the aggregate queries. The server and
UI share the Pending crossover rule; the provider-effect classifier remains the
single authority for whether a blocked row can represent running work. Ambiguous,
unknown and access-removed outcomes stay busy. Execution Run input stays outside
these primary counts and crossover facts.

The CLI reduces those coherent facts with the transcript instead of treating an
undelivered first user anchor as accepted work or erasing a different accepted
input. A pending-change push triggers the existing activity recheck, including
when the aggregate queue remains positive. Only that complete activity read can
reconcile its awaiting-materialization guard. A strict whole-session read without
the requested complete activity proof is unavailable. The existing transcript
publication policy withholds live activity and custody facts from finite published
transcripts. Regular message pages, Session lists and socket payloads retain their existing
projection, and the activity read adds no polling or persisted state.

When a generic native runtime-open error occurs after Session creation, the host publishes
failed lifecycle status immediately and keeps its existing input consumer open
for the caller's first message. It also offers any retained daemon-bootstrap
input through the same Pending committer. Once that input is admitted, the host
settles its retryable refusal, projects the failure after the user anchor, and
retires so an explicit retry can start a fresh runtime. A blank failed host stays
stoppable while waiting for input; this path adds no automatic resend or timer.
Typed permanent startup refusals keep their existing Stop-controlled lifetime.

Pending position allocation runs through `inPendingQueuePositionTx`. Its shared
`acquireSessionAccountCursorLocksInTx` owner locks the complete publication audience
in Account id order, including the owner and manager Follow projection recipients.
On PostgreSQL, it then locks the Session row before queue-state reads, so concurrent
startup metadata or activity writes cannot commit between those reads and the
queue-counter update. PostgreSQL and SQLite reserve the next position in one
statement by advancing the larger of the stored counter and the highest still-queued
position. Discarded positions do not affect it. This Account-before-Session order
retains same-Account heartbeat protection and avoids owner-first cycles for mutually
shared Sessions.
SQLite retains its single-writer transaction behavior. Serialization recovery
belongs to `inTx`; admission adds no separate retry policy.

After that recovery is exhausted, a PostgreSQL write-conflict rollback, Prisma's
explicit expired-query transaction rollback, or failure to acquire a transaction
before its callback starts is a definite Machine-input
rejection, `session_input_storage_unavailable`. An indeterminate database commit
remains `outcomeUnknown`. The daemon carries the admission result back to the
new-session UI, which retains the prompt as a draft and shows the canonical
rejection explanation instead of treating a known failure as an uncertain send.
The CLI create result likewise preserves the existing nested `initialInput`
disposition: creating the Session does not establish that its first message was
accepted. Unclassified transaction errors and earlier ambiguous attempts remain
uncertain; the expiry classification adds no retry or input redelivery.
Neither result automatically resends the prompt. A rolled-back first admission
does not itself make the Session's empty hosted transcript unreadable.

In 0.3 development, changing a retained Pending message's requested action
(including Retry) preserves the transaction owner's typed storage failure as
HTTP 503 `transaction-unavailable`, using the existing `Retry-After` response.
The failed action change leaves the retained message available for another
explicit attempt. Unclassified failures remain internal errors with their
originating cause recorded by the Pending service.

For a first turn already presented in the Session, `createPresentedFirstTurnSettlement`
also reads the canonical Action operation's typed spawn result. A succeeded Action
can contain a definite spawn refusal: it settles `pendingLaunch.state` as `failed`,
retains the draft, and preserves the producer's error in `pendingLaunch.failure`,
including its `code`, `launchError.code` and `launchError.agentIsolationRefusal.remedy`
when present. That known refusal is not unknown delivery. `unresolved` remains for
a launch whose outcome is unknown; neither settlement automatically resends input.

## Caller-owned external handoff (0.3 development)

Voice reserves input with `deliveryMode: external_handoff` before dispatching
it through its admitted provider or Execution Run. This reservation belongs to
the caller and cannot be materialized by the Session's main runner. Its admission
checks current Session input access, archive state and content mode; it does not
require the transcript carrier's retained main-runner Machine placement to be
available. The provider or Run ingress still admits actual execution. Ordinary
runner-bound input retains exact Machine-target admission. The existing handled
settlement commits the accepted transcript and retires the reservation.

`submitDurableVoiceTextTurn` separates provider acceptance from that settlement
write. Accepted output can stream while the handled write is in flight; the
durable submission result still waits for that write. If the provider accepts
the turn but the handled request fails, its reply
continues and the result is `accepted_unsettled`, with the settlement error. The
reservation remains in external handoff; Voice does not redispatch it, block it
as uncertain execution, or disconnect the call. The owner records a content-free
settlement diagnostic. A later turn can proceed independently. A rejection before
provider acceptance and a failure of the actual reply retain their existing
failure paths; neither is converted into settlement success.

## Correlated Session answers (0.3 development)

`session.message.send` has one canonical `reply` intent: `none`, `wait`, or
`return`. Legacy boolean `wait` remains an ingress adapter; combining it with
`reply` is invalid. An observation timeout or cancellation ends observation,
not accepted execution, and is not an answer, pass, or task expiry. New reply
intent fails closed when the target Home does not support its protocol.

In 0.3 development, the shared reply-capability reader distinguishes an
affirmative unsupported result from an unavailable read. Transport failures,
authentication failures, missing scoped authorization and invalid responses
hold the exact input with `outcomeUnknown`; they cannot permanently reject it
as `session_input_target_update_required`. Recovery retains the original local
id. The current Home's `404 { error: 'Session not found' }` is also unavailable:
it masks missing Session access rather than proving the capability route absent.
An absent route still reports unsupported. The reader logs only the route,
Session id and content-free failure class.

`none` creates no answer obligation. `wait` observes one exact answer inline;
ending that observation does not promise an unsolicited later return. `return`
retains the admitted return destination when its inline consumer retires. A
caller-provided `timeoutSeconds` bounds observation only, without a separate
coordination deadline. Run-lifetime waiting remains the distinct
`execution.run.wait` owner; neither parent idleness nor a Run's terminal status
substitutes for the exact submitted input's outcome.

`session.input.result.get` resolves a provider-accepted primary steer against
the exact incumbent Turn recorded in its committed receipt. Its final text can
precede the steer row in the transcript. The read uses the incumbent's
published assistant anchor when present and leaves the Turn and start count intact.
Only the input that started the Turn carries its start witness. A committed steer
carries the incumbent Turn's accepted ID and result. For a waiting Send, Home
settles the steer’s Reply when the incumbent finishes or when the steer is
committed after completion. The waiter reads the committed message named by
that Reply, including when it precedes the steer in transcript order.

When a person Sends with `reply: none` after Stop, an issued Resume whose
acknowledgement times out leaves the Action's accepted Pending receipt intact.
That receipt confirms custody. The exact input's delivery status records
provider consumption. A Resume timeout before dispatch carries the Resume
phase and the retained admission so the caller can see where progress stopped.

The original Pending input owns optional strict reply progress. Materialization
carries that progress to the same input's committed `SessionMessage`; there is
no separate obligation table. It retains admitted source correlation, exact
accepted turn, one immutable outcome, and inline/return disposition. Result text
remains in its normal encrypted/plain message envelope. Explicit answers and
passes name the original input; an unrelated later final or publication cannot
fulfill it. A committed explicit publication wins over automatic final fallback.
The host prompt context supplies `reply_session_id` and `request_local_id`
for that admitted obligation. Role guidance examples are descriptive: callers
must use those real identities, and prompt text cannot create reply authority.
An explicit pass uses the same fulfillment owner as an answer; it is not an
empty final message or a new send back to the requester.
Failed, cancelled, passed, and terminal-without-result outcomes remain distinct.
For a cancelled foreground turn with an exact committed assistant-message anchor,
the outcome retains that result reference. The authorized result reader resolves
its `partialText` and message reference for inline replies or late return;
original-input progress contains no partial plaintext. A later assistant row
cannot replace missing or unreadable partial content. Cancellation without a
committed partial keeps its payload-free outcome.

Protected Workflow V2 invocation inputs use that same reply intent and original
custody, retaining their derived Workflow input localId through Pending retirement.
The Workflow producer requests `wait` and its observer reads the typed original
outcome; a pass does not depend on response text. The existing Workflow progress
retains that typed outcome across restart, independently of selected result text.
A reference-only answer with no readable text needs attention rather than becoming
fabricated text. Historical inputs with authoritative reply status `none` retain
exact-input transcript observation. Unavailable reply custody holds. When an
unfulfilled original names its accepted Workflow turn, the same result reader can
observe that terminal turn only if its Workflow invocation also matches the
protected input identity. A completed turn whose final-message anchor is missing
can supply text only from committed, foreground assistant rows tagged with that
exact runtime turn; stale range anchors do not substitute for that identity.
Explicit original outcomes still take precedence, and an active or unmatched
turn, provisional text, or a later foreign reply cannot complete the input.
V2 input remains host-authored:
a return destination requires admitted source-Session correlation, and it cannot
claim a person's composer origin or downgrade to V1 to acquire reply support.

The existing `waitForSessionInputResult` observes this custody and resolves an
answer's exact committed message, not the latest assistant text. A strict
`SessionMessageRefV1` contains the captured Home, Session, and actual committed
message id; Pending ids, local ids, and turn ids are never message references.
Normal current access and content-mode checks still precede disclosure.

An API-token invocation's daemon executor holds Home's minted execution token,
which Home's Session socket does not admit. In 0.3 development that executor
observes the input through Home instead:
`GET /v2/sessions/:sessionId/messages/by-local-id/:localId/reply?wait=settled`
holds the reply read until the original custody has an outcome or is no longer
`available`, then answers `SessionMessageReplyWaitResultV1` with
`settled: 'reply'`. It answers `delivery_blocked` when Pending blocks the
still-queued input: the input stays retryable and its custody stays open, and
the executor's Pending reader returns the same blocked result as for a block
before the read. The held read also ends with `session_archived` when the
Session is archived and `server_shutdown` when Home closes; a caller that leaves
gets no answer. Access is admitted once when the read is held. The custody
writer's outcome change, every committed Pending publication, Session archive
and delete announce `happier:session-input-reply-changed:v1` on the node and its
cluster peers, and
the cluster reconcile after a possibly lost push wakes every held read to
re-read. The executor's existing readers still decide the result from the
re-read custody and transcript. A signed Workflow start can opt in with
`pendingRequests=unknown` or name its last known permission and user-action
counts as `pendingRequests=<permission>,<user-action>`. An admitted, unsettled
wait then answers `pending_requests_changed` with the two current counts when
they differ. The executor feeds those counts to its existing attention observer
and opens the next held read. Home wakes these readers after committed count
changes and never sends request content. Older Homes ignore the counts query,
and callers that omit it receive only the existing settled responses. When the
connection of a held read is lost, the executor opens the same read again; a
signed Workflow start also does so after `server_shutdown`, because it may wait
long for a person. Without
`wait=settled` the read is unchanged. An older Home that ignores the opt-in
answers an unsettled read at once, and the executor settles it once as
`result_read_failed` with cause `reply_wait_unsupported` instead of polling.

In 0.3 development, `session.input.result.get` with `projection: 'reply'`
reads that same original reply custody for agents and CLI callers, including
queued inputs before transcript materialization. Mounted plugins can read
reply progress for their own committed original input. The Action returns the canonical
`available`, `none` or `unavailable` projection without loading answer bodies;
omitting `projection` keeps the existing native input-result read. Plugin
callers retain their original producer/receipt check before reading progress.
Single and batch HTTP reads share demanded set acquisition beneath the original
input owner, preserving Pending precedence and current access/source checks.
The shared portable SQL binding boundary chunks queries without limiting the
requested result set. Observation never consumes or changes reply progress.

Inline consumption and late-return release use the original input's authenticated
CAS. Late recovery runs in the existing owning Machine daemon, using a finite
indexed page of original inputs on startup, reconnect, or a content-free hint.
That daemon may acknowledge returned custody, not author outcomes or consume
them inline. Missing current requester credentials/access leave custody pending;
hosting a foreign Session does not authorize borrowing another Account's keys.
Lost acknowledgments rejoin the deterministic returned-input identity.

Receiver check-in requires the current Account snapshot to be network-confirmed.
The snapshot publisher admits the first network confirmation of a cached revision
even when its version is unchanged, preserving equal preference values and
publishing that readiness once. Later equal-version confirmations remain no-ops.
A choice that can't be read holds no message: the exchange keeps the check-in it
has, or starts with the setting's default of five turns.

Daemon-routed Actions settle inline/release through
`session.message.reply.observe.v1` on the existing authenticated SessionAction
transport. Its strict input names only the original request Session, local id,
and `inline` or `release`; the current source Session delegates to its existing
reply mutation. It cannot author an outcome or choose another return destination.

Native Run Stop settles the exact admitted turn as cancelled using the host's
existing terminal fact, even after its native transcript writer retires. The
host retains the exact committed partial's local id with that native input turn,
including when a later tool call leaves no final answer. On cancellation it
resolves that id to the actual committed message reference through the existing
transcript reader. Its fulfillment mutation carries a content-free native
binding: Run id, sidechain and committed local id. The current publisher and
accepted-turn checks remain mandatory; the reply owner checks the binding
against the original input's Run/sidechain and exact committed row after that
input. Encrypted metadata is never treated as server-readable proof. Only the
reference enters reply custody; the authorized reader resolves partial text.
An unavailable committed reference leaves fulfillment pending, while a turn
with no committed partial keeps bare cancellation. C3/C4 retain attribution and
publication ownership. A crash
between a native terminal transcript commit and the reply-custody callback can
still leave the ask pending. Current Machine return recovery reads only fulfilled
original custody and cannot author outcomes; re-asking remains the recovery for
that window. Workflow `wait` observation has the exact accepted-turn recovery
above; it does not author an original reply outcome or a return delivery. No
terminal sidecar or separate recovery store is used.

`deliverSessionMessageReply` is the host-only delivery entry point shared with
question answers. It reuses ordinary Pending admission and receiver policy:
idle wake, busy next boundary, person-Stop hold, archive refusal, and offline
retention. Both `wait` and `continue` question answers use that receiver policy:
a busy asker receives the answer at its next boundary, and an idle asker can
resume through the existing inactive-session resume owner.
Returned information has no acknowledgment obligation and does not reset the
autonomous exchange. Its protected actual sender selects mute policy; only a mute
that was read stops a message, a mute list that can't be read doesn't. Display
attribution never supplies source authority. Original question/input owners
choose the destination and answer eligibility; authored metadata cannot do so.
An answer returned to an Account-origin Ask keeps that original input's exchange
root through the existing committed-acceptance reader. The return itself does
not count as a turn; a later actual autonomous child counts at the same original.

A person's Ask may supply an exact `returnToSessionId` with `reply: 'return'`.
Current present-person admission binds that destination as protected
`replyIntent.humanOrigin.sessionId`; it never invents an Agent source turn.
The accepted target input supplies the original request local id and retains
this binding through materialization and late recovery. A public destination
field alone grants neither present-person authority nor access, and human,
Agent and Discussion return origins cannot be combined. A shared target may
belong to another Account: the original authenticated receipt retains the
requester, while the target's publisher retains execution authority. Target
settlement rechecks the requester's input permission and private return
destination and its audience through the canonical context-disclosure policy.
An admitted Machine signed into the requester's Account recovers through the
existing indexed original-input inventory and returns with its own credentials;
the ordinary send owner resolves the return Session's current hosting Machine.
the target's Account receives no authority over the private source. Result
reads and return acknowledgments recheck target read access and source input
access. Revocation leaves the original result retained without disclosure.
The composed composer
journey still needs its owning loaded-runtime validation. Voice later-return
binds its captured Session through the existing Action person-approval flow.
Only a real present-person approval decision admits that human-origin return;
the Voice tool itself remains Account automation and cannot manufacture a causal
turn or approve its own request. A saved approval waiver does not supply human
authority. The current source path supports screen confirmation, not an inferred
person decision from a generic spoken tool call. Ordinary Voice wait remains inline.

Public Session sends may also carry the existing raw-ingress `structuredInput`
envelope. Admission retains its validated exact references in the existing
Message metadata envelope; it does not reconstruct them from display text. A
client must refuse an endpoint that would silently ignore this field, including
on an informational `reply: 'none'` send. Source-bound attachments additionally
require the target's actual preparation contract; copying a source handle or
local path into a target payload is not admission.

Targeted Composer staged media captures an immutable source submission through
the existing custody owner, then creates independent target-bound snapshots.
Cross-Machine preparation reads the source through `inspectComposerContent` and
the existing staged-media reader upload. Raw target handles reach the target's
normal finalizer; admitted SessionMedia output is not sent back as raw input.
The prepare RPC's optional typed `sourceComposerRef` keeps the captured source
identity separate from a Pending edit's possibly rotated admission local id.
Existing settlement carries each exact release intent (handle, execution target,
owner and claimant), releasing submission snapshots after finalization while
retaining the mutable source draft. Enqueue acknowledgment alone does not
release those bytes. This is development-source behavior, not loaded-runtime or
all-media support certification.

Request equality ignores only validated staged-media transport handle ids;
content identity, selection, presentation, destination, reply and requested
action remain equality-bearing. The same serializer owns plain digests and
keyed encrypted-request evidence. This lets a fresh target snapshot rejoin an
uncertain send without another lookup or equality owner. Pre-fix development
evidence included those ids and can refuse a retry after this change; existing
data remains readable, with no intermediate-shape migration or fallback.

Captured review context uses the existing typed `reviewComments` snapshot at raw
ingress and the existing review-comment builder at transcript admission. Its
source references, anchors, selected bodies and context arrays are not rebuilt
from a rendered summary. The media bridge preserves only schema-valid incumbent
review/attachment envelopes through its generic privacy sanitizer; unrelated
metadata still follows that sanitizer. This does not authorize a caller-supplied
file path or turn review context into an admitted attachment selection.

Legacy uploaded files travel as target-Session-issued handles, not source paths.
The same target prepare RPC resolves them through its actual upload owner before
Pending records the incumbent attachment descriptors. Later materialization
therefore does not depend on the upload process's in-memory handle map. Retry
uses the original Pending/Message correspondence and canonical request equality;
it cannot change the ordered handles or authored action. A target missing the
required prepared metadata is refused before creating a new Pending input.
Native image admission still verifies the actual workspace file, path and hash
through the existing attachment verifier. Native URI sources retain the ordinary
uploader's file-reader lifetime rather than promising a new immutable byte store.
If the issuing process loses an upload before original admission, preparation
returns `session_attachment_upload_checkpoint_stale` only after the existing
Pending/Message reader establishes no original input and the actual issued
record is missing. The Composer removes only the matching attempted upload
checkpoint, keeping the source draft and message local id. The next explicit
retry uploads again; there is no automatic retry loop. Ambiguous, transport and
unclassified failures retain the checkpoint, while an already admitted input
continues to rejoin its original descriptors after the upload store retires.

Channels retains its external endpoint, original external-message correlation
and outward delivery custody. It consumes this exact Session input/result owner;
Session answer return does not create a second external send or a Channels
outbox. Automation's immutable final-result handoff remains its own contract.

## Autonomous check-in (0.3 development)

Protected Pending admission and the native Session Turn owner share one count on
the admitted input's exchange root. Admission alone does not spend allowance:
the exact accepted input must join its actual new-turn witness. Same-turn
supplements, steering and returned answers do not count. At the exchange's
check-in limit, the next autonomous input remains Pending with
`autonomous_check_in`. The root's person can Continue, allow ten more starts, or
Stop through the existing revision-bound exchange control. A person’s own
queued input can start a fresh exchange past this hold. It leaves the old
autonomous original queued under the old exchange’s controls and starts with
zero autonomous starts.

When Pending initializes a Discussion-origin exchange, it reads the originating
Discussion's check-in override. An absent override uses the Account setting.
Later admissions use the value stored on the root. An explicit Never pause
disables check-ins for the exchange. Spawn depth and authority still apply.

The receiver Account's Pending reader includes `autonomousExchangeRoot:
{sessionId, localId}` only on a queued `autonomous_check_in` hold whose original
root is readable and belongs to that Account. Shared viewers and restricted
Session runtimes do not receive the pointer. The client keeps this exact pair as
`pendingAutonomousExchangeRoot` for the existing exchange controls; absence on
an older Home leaves those controls unavailable. Continue releases the hold and
removes the pointer from the Pending projection. No latest-message lookup or new
exchange authority is introduced.

Within one Account, causal inputs retain their original root. A Follow wake
from a person's committed message uses that exact protected input, even while
the source Turn is still running or its provider acceptance is settling. Wakes
from terminal Turns or foreground requests inherit the root of the exact Turn
they name. A person's new input starts a separate exchange. A cross-Account
agent cause instead joins the receiving Session's current Account-local root.
If it has no prior local input, the protected incoming input becomes that local
root. Only the receiver's current check-in setting and native starts apply;
neither the foreign actor nor their private preference crosses the boundary,
and the foreign root is not mutated. Follow wake admission uses the same local
root read; Discussion source observation no longer holds an otherwise authorized
original solely because its author belongs to another Account. Pending still
enforces the receiver's check-in before the effect. This changes autonomous
start accounting, not the separate cross-Account late-return contract above.

Blocked input no person wrote, such as a Follow notice or a message an agent
caused, keeps its row and block reason whatever that reason is, and later input
continues. A check-in hold keeps its own release rules.

A Follow wake for a turn the host started for a finished Run's update, or for a
turn a Workflow step started in the Session it continues, has no accepted source
input. It continues the exchange of the source Session's latest input, so it is
delivered and counted there.

Run-caused Session wakes use the receiving side's exchange: the most recent
protected person-written input in that Session is their root, not an inherited
root on a later agent input or a fabricated parent input of the Run. With no
person-written input, the exact Run occurrence supplies the root through its
existing deterministic Follow input identity. Only an actual new native turn
spends allowance; quiet Run context and personal Inbox delivery do not. A new
person-written input resets the receiving exchange. Existing Stop and check-in
controls still apply; missing parent lineage never creates a separate hold.

Exact Execution Run targets are excluded from this Session check-in count. They
remain bounded by their own lifecycle; their parent Session's own autonomous
turns are already counted. They do not inherit the parent's Stop/busy/check-in
projection, and do not require a Run-to-Session start-witness protocol.

## Quota reset starts (development)

Reset start changes the requested action of one already admitted main-conversation
Pending row to `reset_start`; it does not enqueue another input. The binding names
the qualified B source, record, meter, and exact accepted history witness. Protected
reset dates and window details stay in the Account-mode B envelope, not in Pending
metadata. The server's canonical provider selector withholds this action before
claiming delivery, independently of the connected runner's version.

The existing admitted Machine recovery scheduler opens the exact witness and current
B observation. Its shared readiness evaluator requires current authority, a fresh
usable observation, and the witnessed actual window transition. Small provider-clock
revisions within the same qualified window keep the original hold and its reset
boundary. A distinct, comparable window must be observed before release. Unknown,
stale, changed, or unavailable facts leave the same input held with an explicit reason.
Existing Pending updates, reconnect, and settled quota-loop ticks wake this owner;
the hold has no arbitrary expiry or separate durable queue.

A held message in a Session on another person's computer goes by its reset time alone.
The App or command line that opened the readings for the press adds `resetAtMs` to the
binding. For an encrypted Account this is the one time its Home learns, and it is sent
only when the Session's Machine has another custodian; meters and all other readings stay
encrypted. A plain Account's Home can read the time anyway.
The computer uses no sign-in of the requester for this and opens none of their readings.
At a reconnect and at the existing Pending wake it asks the Home over its installed
socket (`session-pending-timed-reset-starts-read-v1`) for the holds in other people's
Sessions. The Home names Session id, message id and time, only for holds whose admitted
target is this Machine and installation and whose person still has access. The release
names the same three facts and changes the row only while exactly that hold stands.
The computer's own Account's holds always go by their readings, also when the field is present.
Known limits: a limit reset early is not noticed, so the message still goes at the
planned time. When the provider moved the reset later, the message goes once at the
planned time and ends in the ordinary usage-limit handling. An older Home refuses the
unknown field, and the person sees that the message can't be held.

The Home refuses a new hold that could never end: a Session on another person's computer
without `resetAtMs`. An Action signed for an API token or an agent of an encrypted
Account leaves the time out, so it gets this refusal at once. A Restricted computer, also
the person's own, can't read waiting messages or usage. It offers no reset start, and the
Home refuses the hold there too.

Release uses the installed Machine socket and the ordinary requested-action CAS.
The server rechecks the retained admission target, current installation and reset
operation support before replacing the exact witnessed hold with ordinary enqueue
and authorizing activation for the hold's owner, so an ended Session starts on
another person's computer as it does on their own. User cancellation uses semantic withdrawal;
once delivery custody is consumed it reports the existing delivered/unknown outcome,
not successful cancellation. Unsupported Machines cannot admit the reset action.
The incumbent Home Pending Input revision 4 identifies support for this arm and
its release/read transports. The daemon publishes reset operation support only
when that cached Home revision is available and its actual reset owner is mounted;
older or unavailable Homes retain their existing capability projection.

Quota reads obtain source-filtered waiting metadata from the existing Pending read
owner, under canonical Session access. Its `authorityCurrent` fact comes from the
same admission checks used by set/release. Clients open B to project readiness; the
server does not decrypt quota facts. Predecessor UI readers treat an unknown non-null
requested action as an unsupported blocked row rather than defaulting it to enqueue.
Current delegation is not a promise that a daemon is online or that its private
requester custody is readable. Only the captured Machine recovery owner can release:
after its actual B opens succeed for its own Account, or after the hold's own reset time
for another person. It never reads another person's quota with the custodian's B
credentials. Ordinary shared Session input remains
supported, but shared edit permission alone cannot author an owner-Account reset.

## Claude background activity and delivery readiness (development)

`after_runtime_idle` consumes the existing Runtime Activity projection. Claude's
SDK runtime keeps task activity in one ledger keyed by native Session and task id.
An owned SDK stream or an exact native tool call associates the task with its
actual query object. This association is independent of transcript presentation.
A successful resume transfers the task to its newer query; terminal facts and
process exits from the older query cannot settle the resumed execution.

Losing a query observer demotes its unresolved tasks to unknown while retaining
their exact identities. Only that query's observed native process exit settles
its owned tasks. Foreground completion and query disposal do not prove process
exit. Failed physical disposal retains unknown activity, reports a default
warning, and preserves the original provider failure delivered to the caller.
Explicit SDK retirement attempts all registered owned queries, including queries
whose earlier cleanup failed. Releasing source observation cannot skip those
physical cleanup attempts. Retirement rejects failed cleanup, preserving the
original single failure or all failures with their cause. Transient control query
creation uses the same owner and cannot begin after retirement starts.
Cancellation prioritizes the foreground turn while it is in flight. After local
foreground completion, even while its query is still draining,
a background task is targeted only through its known query owner; an uncorrelated
shared hook does not authorize choosing an arbitrary query. TaskStop and TaskOutput
hooks use the target owner captured by their exact tool call; an uncorrelated
shared hook cannot settle a task owned by another query.

A first-party SDK local presentation prepares invocation hook resources separately
from the retained remote Session endpoint. Preparation grants no task authority.
The host reports an actual launch before that local binding can own activity in
the same ledger, including a resumed task with the same native tuple. Older SDK
hooks cannot attribute their observations to that binding. The launch builder's
explicit direct-child qualification and actual process closure settle only that
local owner; an unproven wrapper outcome loses observation. Failed preparation
releases its pending resources, and cleanup failures remain observable without
undoing positive provider-close evidence. External or unattributed tasks remain
conservative when the last SDK query exits, because that exit does not prove a
separate terminal process stopped. The unified terminal's current owned host can
publish physical provider-close proof through
its scoped exit subscription and settle Activity without another prompt. Wrapper
death, post-spawn errors, and SessionEnd alone remain unknown. A confirmed dead
pane demotes unresolved activity to unknown; an inconclusive liveness probe
preserves the last active facts. Explicit unified disposal loses observation of
unresolved tasks and projects unknown, whether physical cleanup succeeds or fails;
already proven native closure remains idle. Retained or external hosts without this
subscription remain conservative; see the Claude
terminal host ownership contract in [CLI architecture](./cli-architecture.md).
The SDK execution adapter preserves the same launch builder's
`providerExitOwnership: 'direct'` qualification through the existing system-tool
resolution. It emits `providerStopped: true` only with an actual exit or signal
from that exact resolved invocation. Shell-wrapper exit and missing qualification
retain unknown Activity; a numeric root exit code is not provider-stop proof.
The Agent terminal host retains that launch qualification when projecting its
immediate child exit to the Agent runtime.
A managed child operation error, including cancellation after launch, does not
settle its physical-exit waiter. Its owner still awaits actual child exit.
A completed query observation can report idle without releasing its physical
query owner. The same activity ledger retains that owner for Session disposal
until confirmed provider stop, so failed cleanup is retried and reported even
after all of that query's tasks completed. Delayed activity from the completed
observer remains ignored.
Completing a pending source-history baseline releases only its own observation
gap. Lost query observation, unresolved unattributed tasks, and a genuine
source-history observation loss still keep Activity unknown. Historical terminal
pages are admitted through the same bounded source owner as fresh pages; the
provider readers already support that replay projection. Delayed task-cancellation
responses clear only the captured task and turn, preserving a newer resumed owner.

The host owns delivery of this projection to the server. Binding or retiring a
runtime keeps Activity unknown until a provider snapshot supplies its state. The
first runtime listener refreshes the canonical provider watch if prompt-outcome
observation had already started it, so its current snapshot is still delivered.
A rejected publication
reports one default warning per failed enqueue, including when callers await it.
The projection retains its existing retry and ordering behavior.

## Explicit non-interrupting delivery (development)

**Steer now** requests immediate delivery of the exact Pending row without
interrupting the agent. The server claims it as `send` when the foreground is
ready and `steer` while a turn is active. An idle live runner accepts it through
its ordinary prompt path. If active steering is unavailable before provider
effect, the runner refuses the row as `steering_unavailable`: it stays in Pending
with that reason and can be sent again from there. A turn that ended before the
hand-over leaves nothing to steer, so the prompt is sent as an ordinary one. **Send now** retains its separate interrupt-and-send
behavior.

An execution Run refuses **Steer now** the same way. Every `pending-changed` publication for a Run's row (enqueue, claim, admission,
acceptance, block) names that Run in `recipient`, because the client reads the
Run's queue again only for a publication that names it.

The server's existing requested action accompanies the claimed provider action
through the runner queue. This preserves the distinction from automatic
`steer_if_active`: when that conditional steer becomes unavailable before effect,
the canonical Pending owner returns it to ordinary delivery admission, including
`after_runtime_idle`. Explicit steering does not require the foreground or
background activity summary to become idle first.

A delivering Pending row is rejoined before another input is claimed. While the
native turn remains steerable, a further steer can follow delivering steers
whose claims the same runner already holds. If a claim reply is lost, the
runner's next claim returns that unheld row before any younger steer. Ordinary
inputs remain serialized, and unaccepted steers still count as live work.

The reviewed Session input handoff used by the Database Workbench brief and
deployment telemetry submits its Send with the existing `enqueue` intent.
Pending holds that input until the Session is idle.

In 0.3 development source, the Claude plugin's transcript lifecycle mapper treats
the exact main-chain `[Request interrupted by user]` and
`[Request interrupted by user for tool use]` markers as foreground aborts on both
text and user-prompt observation paths. The existing input owner can then release
a waiting **Send now** prompt; the abort does not prove acceptance of that follow-up.

Claude terminal readiness uses positive native generation evidence even when a
turn-start lifecycle signal is missing or delayed. Input safety and provider
acceptance remain owned by the existing terminal readiness and custody paths.
Once a provider effect may have occurred, steering failures do not automatically
replay the prompt through ordinary delivery.

Claude unified-terminal prompt identity uses one normalizer for submission hooks,
transcript acceptance, and echo suppression. In development source it accounts
for native paste wrappers, line endings, and Claude's expansion of each pasted
tab to four spaces (observed in Claude Code 2.1.316). A replay seed containing
tab-indented history must therefore correlate with the provider's space-expanded
prompt; other indentation and content differences remain distinct.

## UI settlement convergence (development)

The UI writes its exact enqueue request to durable outbox custody before POST.
After an exact Home acknowledgement, enqueue and retry inspect the current row
and retire an enqueue in one transaction. A persisted cancellation keeps custody
until Home confirms removal. Quarantine retains its diagnostic row.

Pending provider acceptance carries the exact `localId` through `SessionClient`
to server settlement. The server transaction
commits or updates the transcript message and removes that Pending row.
Transcript and Pending state are then published through separate events.

In 0.3 development, acceptance that names a primary Session turn waits for that
exact turn row before retiring Pending. Either clear `acceptedTurn` or the
existing plaintext accepted-delivery envelope supplies the identity. An active
or already terminal row permits retirement; a missing row returns
`turn-publication-pending` without changing custody or transcript state. This
prevents an independently delayed begin from exposing an idle Session after
its accepted input disappears. Execution Run inputs use their own lifecycle,
and historical opaque acceptance without a turn identity retains its existing
settlement behavior. The native begin remains independent of settlement.
The host records that turn once the Agent's `send` returned without a refusal or
an uncertain outcome, not with the Agent's first output, so the Session is busy
from the hand-over on. If the Agent refuses the message afterwards, the turn is
closed as cancelled and the message keeps its refusal.

Retained next-turn Follow originals and returned answers are informational
context, not additional native Turn or permission witnesses. The current host
binds only the exact originals represented in its final dispatched prompt to
the primary input's actual native outcome. Their existing Pending settlements
precede the primary's settlement; an omitted original is not thereby accepted.
Exact claim, publisher and target checks still precede settlement. The operation-scoped retained-context
proof is described in [compatibility](compatibility.md#retained-quiet-input-03-development).

In 0.3 development, consecutive Follow update wakes from the same Session can
share the next native intake. Home keeps each claim in Pending custody. The
host attaches the queued companions to the same Follow context budget, settles
the primary wake before its represented companions, and leaves omitted updates
queued for a later intake. The exact primary supplies the Turn-start witness.

For ACP in 0.3 development source, provider effect correlated to the exact
dispatched prompt witnesses consumption even before `session/prompt` responds.
The public ACP producer emits `input-accepted` through the existing host
settlement path before releasing that turn's buffered output. A later typed
turn failure retains the output and failure cause but does not return the input
to Pending; a user retry is a new input. Transport loss without witnessed
effect remains unknown. Previously blocked rows can accept later exact
acceptance evidence through the same Pending owner. A terminal turn or an
admitted user transcript row alone cannot reconstruct missing historical
acceptance evidence. Loaded-runtime and historical-row replay remain separate
validation from this source contract.

An opted-in ACP hard cap settles the submission waiter even when the Agent has
not replied. Mode/configuration updates alone are not prompt-turn effects and
leave delivery uncertain; actual correlated prompt output remains acceptance
evidence. The cap does not create a second acceptance or timeout owner.

Uncertain recovery in development source uses the same configurable Action
policy on UI, CLI and Agent surfaces. `session.pending.markHandled` resolves
confirmed historical main-conversation input without resending it;
`session.pending.dismiss` archives uncertain custody; and
`session.pending.sendAsNew` atomically replaces it with the server-owned new
Pending identity at the same place in the queue. These dangerous operations default to Ask first. They delegate
to the existing authenticated Pending routes and `pendingMessageService`
transitions, preserving their access, idempotence and settlement checks.
The host claims the replacement through the ordinary Pending wake. Home uses
the replacement's predecessor to validate any original wait still present in
the copied envelope. The failed reply stays on the original, and the replacement
can start its own Turn under the retained requester receipt.
When the Session is stopped, Send as new by its owner also asks Home to start it,
as Deliver and resume does; another participant's choice only queues the
replacement. `session history` and `session.transcript.get` name each uncertain
message after the newest one, with the commands for the choices it permits.
Dismiss and Send-as-new support exact Execution Run targets; Mark handled has
no target-run operation. Withdrawal still reports delivered/unknown custody
instead of substituting for these explicit recovery decisions. Local outbox
Retry Send remains a retry of its existing operation.

Native Session retirement fences incoming evidence before disposing the Agent.
At that fence, the host publishes the existing exact custody-unknown outcome for
each unresolved input, before waiting for native cleanup. Slow or failed cleanup
therefore cannot leave that input labeled Delivering solely because disposal has
not finished. Accepted, rejected and already-uncertain inputs retain their prior
evidence. This does not prove pre-effect rejection or authorize automatic replay;
the existing explicit recovery Actions retain uncertain custody.
The host's replaceable native-runtime adapter keeps this exact-outcome callback
bound through disposal, then retires its binding epoch even if cleanup fails.
Runtime events and model sources are fenced when retirement begins; that fence
must not discard the custody outcome produced by retirement itself.

The acceptance operation optionally retains the host-witnessed acceptance time,
actual delivery kind (`newTurn`, `followUp`, or `steer`), and turn identity in that
same user Message's `deliveryResolution`, using the explicit private Session-mode
envelope described in [encryption](encryption-sessions.md#private-accepted-delivery-and-human-completion-facts-03-development).
The canonical writer rejects mode mismatches before mutation, and replay preserves
the first retained facts. Missing historical detail remains unknown; requested
steering intent and server settlement time are not acceptance evidence. This adds
no transcript row, accounting event, or second lifecycle owner.

The UI applies transcript-authority filtering before matching committed user
`localId`s against displayed `server_pending` rows. Each matching queue requests
its canonical Pending snapshot even when the transcript reducer already holds
the identical message: transcript equality does not establish Pending freshness.
The existing Pending `recipient` selects either the main snapshot or the exact
execution-run snapshot. One message batch refreshes each matched target once.
Each snapshot reconciles only its own recipient and preserves sibling targets.

The committed twin alone does not authorize removal: a current server snapshot
may legitimately retain the row. Canonical snapshot reconciliation, local-outbox
custody, and repeated-message side effects keep their existing owners. This
recovery adds no polling or retry policy.

The pending snapshot owner coalesces the complete read and reconciliation for one
Home and recipient while the session's Pending version, transcript, decryption
context, and captured transport lifetime remain unchanged. A newer receipt,
transcript update, or local Pending edit starts a fresh server read, bypassing
generic HTTP in-flight sharing. Publication rejects reads captured before the
current Pending version, including first-open sessions with no loaded transcript
sequence. Socket receipts publish their version before awaiting transcript
materialization; row retirement still waits for that materialization. Existing
acceptance and committed-sequence fences continue to protect in-flight sends and
legitimate durable Pending/transcript coexistence.

In 0.3 development source, opening a Session can reconcile an empty main
Pending snapshot locally when the scoped Session carries both a queued count
and a Pending revision of zero. A nonzero revision can still carry recoverable
discarded inputs when the queued count is zero. Explicit refreshes and exact
Run reads continue through the server snapshot owner.

In development source, acceptance fences bind to the recipient's refresh
outstanding when HTTP success arrives. Waiting for response-body identity
validation cannot attach that earlier acceptance to a newer read that already
proves row removal. The shared requested-action entry point reconciles the exact
Home, Account, Session and recipient on row `not-found` and `action-conflict`, then
preserves the original action error. This covers Send now, steering, and resume
actions without UI-owned row removal.

To distinguish settlement from display failures, inspect the canonical Pending
read for the exact Session, target, and `localId`. A retained server row points
to acceptance or settlement; an absent server row with a stale mounted Pending
row points to client convergence. Host contention can delay either path and is
not itself evidence of a projection defect.

Accepted settlement retries transient server `internal` responses, lost ACKs,
typed transaction-unavailable responses, and `turn-publication-pending` for the
lifetime of the existing Session/runtime authority. These retries settle the same exact accepted
`localId`; they never re-inject input into the Agent. The existing typed server
delay is retained; internal failures reuse the response-loss retry cadence. On
the first `turn-publication-pending` for a new Turn, the runner waits for its own
Begin, which the lifecycle may queue after acceptance. The Machine outbox
keeps that wait pending across transient delivery failures so the exact Begin
can bypass its waiting settlement. A matching applied Home receipt resumes
settlement immediately, a final refusal delivers its typed cause, and retiring
the originating handle cancels the wait. If Home still reports publication
pending after an applied receipt, the runner uses the existing response-loss
cadence. This contract requires matching 0.3 development readers and writers.
Retries stop on Session close, connection/consumer replacement, exact retirement,
or a permanent settlement error. Each retry is recorded in the default Session
file log without writing to the Agent terminal.

When an accepted row remains unresolved after a non-retryable settlement result,
the session runner records a file-only info diagnostic with the Session and
exact `localId`. This includes terminal transport failures, server no-ops
without exact committed proof, and unexpected resolution crashes. The
diagnostic is present at the default session file log level and does not write
to the Agent's interactive terminal.

## Composer custody (development)

In current 0.3 development source, `session.pending.edit` owns queued-content
edits from the Session Composer, Agent/MCP and CLI surfaces. It executes on an
answering client with that exact Account's Pending input loaded, reusing daemon
Composer preparation, the existing Pending PATCH writer and accepted/abandoned
media settlement. A caller supplies raw structured input, never prepared custody.
A supplied replacement local id is retained through preparation, PATCH and
settlement. The mounted Composer retains its original editor precondition through
the existing live Action approval lifetime, so a changed or abandoned edit cannot
write a successor document after approval or preparation. This process-local
precondition is not serialized Action input. Without an answering client the ordinary Action client
routing returns its typed unavailable result; it does not create another writer.

An accepted PATCH remains accepted if post-accept notification fails; the result
reports failed settlement while the edited Pending row remains authoritative.
Action Off/Ask/Allowed policy applies before preparation and writing. Agents and
MCP ask by default, because the edited message keeps its original sender. The
request carries the full replacement text. A person's own edit in the app applies
directly, and they can set Agents or MCP to Allowed. These
changes add no Pending persistence format, queue lifecycle or delivery policy.

`submitSessionUserMessage` checks confirmed Pending cancellation before reporting
outbound handoff. Cancelled input keeps its Composer and review drafts. The
public Sync submission entry point carries the caller's captured Account
lifetime; retirement fences draft clearing and further effects, while an
acknowledged or locally retained Pending input still reports
`persistence: 'pending'` with its exact `localId`.

A message leaves a Session's or Run's box at Send, before that handoff. The
device-local draft record keeps its text, references and attachments in
`localSupplement.submittedComposers` under the message's `localId`, and its ordinary
outgoing row shows the text in the conversation. The handoff drops the kept copy. A
definite refusal returns it to the box, before anything typed since. Without an
answer, and after a reload, the App first asks the Home by `localId`: a message that
arrived doesn't come back into the box. Until this is settled, the draft isn't synced.
New Session and Run launcher boxes keep their text until they have started.

Initial Queue submissions with raw Composer attachments use the same daemon
prepare admission as Pending edits before creating local outbox custody. An
unreachable prepare leaves the draft with its caller. Both writers use the same
canonical prepared-record builder, including SessionMedia metadata and staged
handles. Snapshot projection reads the finalized admitted attachment selection,
not the draft staged-media input; an attachment-only row remains a queued Message
even when its text is empty. Successful enqueue acknowledges that exact accepted
fact to the daemon after the server ACK; failure before local custody or a
confirmed cancellation
uses the existing abandonment operation when cleanup is needed. Settlement and
cleanup remain fenced by the captured Pending owner, including callers without an
explicit Account lifetime. These are current-process admission effects, not a
new durable attachment-settlement queue.

Upload attachment drafts remain in their shared in-memory owner until explicit
clearing; opening additional Session or new-session scopes does not evict unsent
drafts. Prompt recall reads authored `displayText` through Session-core and
preserves its whitespace. An absent display value retains the expanded-text
fallback; an explicitly empty display value does not.

## Claude acceptance evidence (development)

Claude Unified's input arbiter requires a unique matching input before native
prompt evidence can settle Pending custody. Hook `prompt_id` and ordinary JSONL
`promptId` share one acceptance identity, normalized by Claude's lifecycle event
adapter. A transcript UUID supplies identity when no prompt ID exists; native
queued-command consumption uses its own transcript UUID. Turn IDs remain
lifecycle metadata because one turn can contain several inputs.

`UserPromptSubmit` can run when Claude enqueues an in-flight steer. It does not
prove that Claude has consumed that steer, including while injection is still
pending or after native terminal custody is established. Idle/new-turn prompt
acceptance keeps its existing hook behavior. In-flight acceptance instead uses
the exact native enqueue/remove/queued-command evidence, or the ordinary native
user row that consumes an interrupted queued prompt.
The queued attachment can precede removal, so the plugin's transcript owner joins
those facts in either order. Cancellation and hook-discard removals do not prove
acceptance. Native command and delivery identities keep canceled evidence from
authorizing an identical replacement input.

Claude binds the host's ordered External Session source importer before treating
its transcript as live acceptance evidence. That importer waits for the canonical durable outbox to receive delivery
acknowledgments for preceding visible rows before forwarding native observations to
Claude's existing matcher and input arbiter. A native `user` row carrying a tool
result remains visible output and therefore participates in that ordering. The
independent raw file follower supplies activity and usage evidence. Native
lifecycle observations, including compact and turn-ending boundaries, use the
same ordered importer so they cannot release Pending custody ahead of output. Fresh session discovery imports from the source's
beginning; authenticated resume replays history without accepting Pending inputs.
The committed transcript baseline loads before source follow admission. Known
resumes hold prompt injection until their authenticated identity and ordered source
binding are ready; fresh sessions replay forward from the source beginning.

The arbiter closes an evidence identity when it accepts an input or finds multiple
matching inputs. Replaying that proof cannot accept a newer same-text input,
even after an older candidate is retired. Closed evidence remains until runtime
disposal because durable ambiguous attempts have no time-based expiry. Evidence
seen before any matching input is registered remains replayable. Native events
without an evidence identity retain their existing unique-text matching behavior.

## Live runner wake-up recovery (development)

A hosted Session can schedule a wake from its Agent tools. The shared Session
runner arms the earliest deadline while waiting for input. It offers due wakes
as one Pending message when the Session is idle. Stop still holds the Session
until it resumes. The hosting machine seals the pending schedules and the
claimed batch together, so a restart can offer the same Pending identity again
if the previous admission was ambiguous. Cancel removes a scheduled wake before
it enters a batch. Once claimed, Pending owns message delivery and recovery.

Pending counts and versions come from the server's projection. A materialization
acknowledgement without that projection retains the last server state; it does
not decrement counts or increment versions. The existing projection owner also
rejects older snapshots and hints, so a delayed empty response cannot hide a
newer pending row. Execution Run inputs retain their separate admission owner.

The session client owns pending-input wake subscriptions. A transient socket
disconnect does not end those subscriptions: idle and active-turn consumers must
still observe later eligibility updates. Caller cancellation and client close
release the client's listeners. The runtime separately aborts its consumer when
the turn or session ends.

In 0.3 development, renewing the Session's Pending contract wakes its attached
input consumer through the existing queue reconciliation. An empty queue
snapshot from before the disconnect can miss input queued while it was offline.

Ordinary Pending updates and explicit queue reconciliation also refresh every
locally claimed main-conversation input, including blocked and archived uncertain
claims. The API client retires exact absent or definitively discarded custody;
a still-present archived uncertain row remains eligible for delayed acceptance.
An acceptance write already in flight retains its custody until that write ends.
The native host passes retirement through its existing active-input binding,
removes the exact unaccepted correlation, and releases an unstarted turn wait.
Claude clears the corresponding terminal queue entry and delivery record without
publishing acceptance or cancelling active provider work. Runtime disposal
unsubscribes the retirement listener.

Idle and active consumers share the same wake handling. The existing backoff for
unavailable adapters does not periodically materialize the queue. Reconnect does
not bypass settings convergence, admission, or the Pending row's blocked state;
an explicitly blocked message still requires person recovery. A confirmed
`provider_rejected_before_acceptance` ends that delivery attempt, not custody of
the original input. Its Pending row remains visible with the rejection reason:
the person can remove it, or deliberately send it again through the existing
Send now/Steer now controls. The shared `session.pending.action.set` Action can
also rearm that same original; it clears the previous provider action and block.
Resuming the Session alone does none of these things.

A person who sends a refused message again wants it in the mode the Session has now, also when the message
named its own. Home notes that beside the row's requested action (`wasRefusedInputSentAgain`) and hands the
computer `sentAgainAfterRefusal` with the claimed message; the sealed text and files don't change. The computer
reads the mode in `readModeForRefusedInputSentAgain`. The message stays its writer's: a guest's runs in no more
than the guest may use, whoever presses. Re-queue under "Not sent" does the same when a refusal put the message
there (`isRefusedPendingInput`). A message that only waited, or was put away for another reason, keeps its mode,
and so does one an Agent, a Workflow or a plugin wrote, or one that an Agent, a limited token or a computer
sends again.

Once admission has settled, the transcript holds the same bytes under the same
`localId`, so the Home blocks a changed version of that row at its next claim.
The App's Edit therefore withdraws such a row and puts its text, references and
plugin attachments below the composer's draft; the person sends them as a new
message in the mode chosen there. A row with uploaded files, pictures or review
comments stays where it is, with a notice, because the composer can't take those
back. The earlier text stays in the transcript, as after
Remove. A discarded row under "Not sent" gets the same Edit. Only the message's
writer gets it. The Home marks a row with
`sentWithLimitedAccess` when an Embed's visitor or a limited token sent it
through the owner's Account, because `accountActor` then names the owner.

A host preparation failure before native turn dispatch releases its local claim
only after Home acknowledges the exact input's durable block. This lets Send now
materialize the retained original after access or configuration is repaired,
then release later queued input in order. Failed block writes retain local
custody, as do provider paths where late acceptance remains possible. The action
uses current input authorization and the existing Pending activation owner;
it adds no recovery poll or runtime supervisor.

`delivery_outcome_uncertain` means an effect may already exist. Its visible
recovery is Dismiss, Mark handled after confirming it was handled, or an explicit
duplicate-risk Send as new through the Actions described above. It cannot be
blindly retried, edited, or removed as though nothing was sent. These ordinary
blocked predecessors, when a person wrote them, retain FIFO for later `enqueue` input, including addressed
Discussion asks; addressing grants neither a queue-priority override nor proof
of native acceptance. Later rows remain Queued, with the predecessor defer
reason, while the earlier blocked row owns its explanation and repair controls.
The per-row Retry Send control is for a failed local outbox operation, not a
second recovery owner for uncertain server custody.

In 0.3 development, Send as new is shown only when the server's Pending recovery
projection permits it. Originals with reply custody, including addressed
Discussion asks, cannot be copied to a new identity; Dismiss remains available.
The server derives this eligibility from the same reply-custody fact checked by
the recovery mutation, without exposing reply progress. An absent or malformed
projection supplies no Send as new eligibility.

Re-queue under "Not sent" also takes a message its sender waited on (`send --wait`). The wait ended with the
discard, and its sender was told so; the row keeps that ended reply progress, because the sealed request still names the wait. An input whose answer belongs to
an Agent, a Workflow or a Discussion can't be queued again (`readEndedPersonalWait`).

Session Follow originals also re-enter Pending's settlement owner before a
provider effect. The existing Follow owner checks the original's current
relations and rules, including the exact manager attachment. A removed or
replaced attachment cannot keep an unstarted original executable; a surviving
overlapping Follow reason remains usable. If losing the route also removes its
source observation, the host asks Pending to recheck the exact retained input
before reporting unavailable Follow context. Confirmed `session_input_cancelled`
retires that input's local custody and releases the next queued input without a
failed turn or Follow ACK. Unavailable reads retain custody, and this check never
replays or cancels provider-accepted work. Resolved questions whose route still
exists retain the source hydrator's current, opened request check.

For Discussion inputs in 0.3 development, the committed append owner selects
the exact `(discussionId, messageId, participantSessionId, throughSeq)` tuple.
Follow intake carries it in `discussionAddressing` and the original reply
destination; the authenticated Machine receipt binds the same tuple to the
admitted receiver. Materialization and the private host turn witness retain it.
Injected question context and bounded `discussion.read` requests cannot advance
to a later feed cutoff; a second question has its own original and cutoff.

Before a provider effect, Pending's
[settlement/readmission owner](../apps/server/sources/app/session/pending/pendingMessageService.ts)
reopens the original reply progress and receipt, including for materialized input. It checks
their exact tuple, the committed question, current participation, access and
delivery mute; newly supplied request metadata is not replacement authority.
A released or revoked original cannot dispatch. Participant removal or
Discussion archive withdraws outstanding returns in that same original custody;
reinvitation cannot revive a withdrawn ask. The client preserves Pending's
`session_input_cancelled` result as a definite withdrawal at the shared final
dispatch boundary. Normal input and in-flight steer then end quietly before a
provider effect: they create no failed turn, second rejection settlement or
synthetic ready/finished notification. The next unrelated input remains eligible.
Other admission refusals, holds and unknown outcomes retain their existing
failure/recovery handling. This does not override ordinary
blocked-predecessor FIFO or the unknown-effect recovery above. The canonical
checks are `validateInputSettlementDomainFactsInTx` with the
[Session reply owner's](../apps/server/sources/app/session/messages/sessionMessageReply.ts)
`isDiscussionReplyDestinationCurrentInTx` and `withdrawDiscussionInputRepliesInTx`;
see [Discussion provenance](session-collaboration.md#discussion-provenance)
for cutoff, explicit/final arbitration and private-review consequences. Native
continuation isolation remains a separate composed-validation obligation.

## Current Queue V2 activation ownership

This section describes development behavior that is not yet a released contract. Pending Queue V2 remains the sole durable owner of message custody, ordering, and exact-row actions. An inactive-session activation request is a small session-level authorization for one exact eligible queued row; it is not another message-delivery state machine and does not change that row's delivery priority.

Managed-Machine power is separate from the Session automatic-resume preference.
The existing per-Machine `wakeOnAcceptedMessage` choice defaults ON for eligible
stopped-cloud input; its exact protected managed wake target remains the owner of
placement. An authorized running Account daemon consumes that target through the
same power Action. Already-queued input waits in Pending when automatic wake is
unavailable. An ordinary message admitted while its Session still counts as
running, but the computer is powering off or gone, also arms that wake when the
choice is on. On any other computer, the Session owner's message asks for a start
when the runner's connection has already ended (Home shows its activity as
unknown); the daemon starts nothing while that runner still lives. Under
`sessionInactiveResumePolicy: manual` the app sends `resumeWhenAvailable: false`
with the message, to Pending Input V5 Homes only, and the message stays queued. The controller lets the submitted Stop or Suspend finish first. For a new ordinary public Send to an asleep, controller-backed
Machine, a disabled preference yields `target_unavailable` before Home takes input
custody. Opening, viewing and prefetching never request power. An explicit app Send
that needs an approved wake reviews its wake child under the original Action.
Existing-Session input invokes that exact child after enqueue ACK without a
second review. While a computer sleeps with its accepted-message wake on, or
during an admitted native Start, an ordinary Account Send enters Pending
immediately and arms delivery when its guest is available, so no request stays
open for the start. A Send
that needs the installed Action receiver waits on the original invocation for
guest registration. Both paths use the existing Pending admission and issue no
additional Start. After a managed wake, the guest's Pending activation waits for
its startup Agent isolation observation to settle on the current connection.
Activation re-reads the exact Pending row and authorization before resuming the
Session. A disconnected guest leaves the input waiting for reconnect recovery.
New-Session Send uses
the verified Session-spawn Action as its accepted input before the Session exists;
the server keeps the encrypted first-message content opaque.
Null-controller resources use the canonical managed-role custodian decision;
paired resources retain their existing controller admission for manual power and
finite Actions outside the Session spawn and ordinary Send paths. Owner-enabled
accepted input may borrow that controller's wake when its requester has Can use
on the exact guest Machine; it grants no controller or
manual-power access. Unattended input uses the existing policy Action and Ask,
not a second Send review.

Machine reads and existing Machine updates publish the recipient-safe
`managedInputRuntime` projection from the managed runtime owner. Its `wakeState`
is `asleep` or `starting` while **Start it for new messages** is enabled; its
`nativeReady` factors the same runtime decision from guest connectivity. Pending
activation combines that native qualification with the exact enrolled guest's
existing reachability. Home Pending owns wake for existing Session input,
including controllerless wake by a running custodian Account daemon. Optional `newSessionWake` comes from
`resolveManagedWakeAvailabilityV1`: finite wake requires the assigned controller's
exact installation to be online, unrevoked and unreplaced now. It is
`{ kind: 'available' }` or `{ kind: 'unavailable', reason: 'no_controller' | 'controller_unavailable' }`.
The Home reads only the declared controllers and invalidates enrolled guest
projections through existing presence/lifecycle changes, not unchanged heartbeats.
Installation rebinds also publish the affected preset collections, so open offers
receive the updated installed-controller binding.
The New Session picker claims
**Asleep · starts when you send** only with owner-enabled `wakeState` and
`newSessionWake.kind === 'available'`, without reading the controller's managed
allocation. Controllerless pre-Session wake is unsupported: start the Machine
before sending. Missing support facts, or an absent or null projection, make no
New Session wake claim. Native Asleep remains visible when immediate wake is
unavailable; this does not withdraw input already accepted into Home Pending.
Policy, enrollment and native-observation changes use the existing Machine
invalidation and push path; opening a picker never requests power.

Shared-editor input can arm inactive Session activation through the managed
Machine's accepted-input wake policy only while it is asleep and
`wakeOnAcceptedMessage` is enabled. On a computer that answers now, ordinary or
managed, it can ask for the start of a Session that Happier itself stopped; see
**A guest's message** below. Otherwise it stays queued. Owner-authored input retains its existing explicit-resume behavior.

- The resumable inactive composer remains usable while its exact target machine or daemon is offline. Ordinary submissions persist in Pending while the session continues to present its offline status. The composer line then names the offline Machine instead of saying Ready or Online. An input that first requires remote attachment upload or preparation stays in its draft if that step is unavailable; it is not queued with attachments silently omitted. When Home refuses an ordinary submission with `machine_offline` because it knows before the App that the computer is away, for example while its Happier restarts, the App stores the same input in Pending; the start preference below still decides whether it asks for a start.
- The account preference **Automatic resume after sending** (`sessionInactiveResumePolicy`) has one three-state owner. All ordinary inactive/offline input persists as FIFO `enqueue`. `when_available` additionally arms the exact Session authorization; `online_only` makes at most one user-present UI resume attempt when the exact machine is currently reachable; `manual` only persists the row. The App sends such a row, and one the person explicitly queues, to Home and not to the Session's Machine, because a Machine starts a stopped Session for every ordinary message it is handed. A message with files still goes through the Machine and starts the Session. Sends from the CLI or an Agent have no such preference and start it. A message its sender queued keeps its turn on that way too: it stays `enqueue` and asks for the start with `resumeWhenAvailable: true` in the Machine's own admission request, so an older waiting message goes first. The default is `online_only`. A Session that the Machine Guard stopped to free memory promises that the next message wakes it, so under `online_only` its ordinary message is armed as under `when_available`; `manual` and a person's Stop hold still win. Under `when_available`, a message its person sends after their own Stop is armed too: once Home has accepted it, the App ends the Stop it was sent after, so the Machine starts the Session when it is back. A later Stop holds again, and a message queued before the Stop starts nothing. Under `manual` the composer makes no such promise and offers Resume. `nextMessageStartsSession` decides whether a screen may make the promise; an archived Session, a held one and one on a deleted Machine say that instead. While a message waits, the composer line shows that message and its recovery instead of the Guard's promise.
- Neither `when_available` nor `online_only` changes an ordinary row to `send_now`; that action remains reserved for an explicit immediate-delivery request. If reachability changes or an `online_only` attempt fails, Pending custody remains without authorization for a later unattended start.
- The user-present public launch request observes the daemon's last physical Stop at invocation. An earlier Processes, Guard or widget Stop does not veto that new request, but a later Stop still retires its launch admission. This is not person Resume intent: native launch still rechecks persisted automatic-resume eligibility and requester custody, and cannot clear a person-Stop hold. Retained internal recovery does not inherit public-request freshness.
- The banner action **Process when online** re-arms the exact Session authorization. **Retry** uses the existing manual resume action when the machine is reachable. **Keep queued** clears that authorization while preserving FIFO delivery. When the computer is reachable, the start may already be under way, and a started runner takes every queued message; the App then also sends the explicit Stop (`handlePendingQueueAction` in `useSessionComposerController.tsx`), if the person may stop the Session. The Session stays stopped with its messages queued until someone resumes it. These actions do not change the account preference or create a second activation path.
- For confirmed stopped or suspended managed compute with queued input and no submitted native effect, **Process when online** remains available even when the retained authorization still says waiting. A Start Ask can lose its live invocation across restart and settle stale without a remaining invocation to report activation failure. Explicit rearming replaces the accepted origin through the same Pending Action; canonical managed-role admission and the existing Action review still decide power. Inactive held rows use this recovery rather than **Send now**; native progress, lost storage and uncertain delivery retain their existing presentations.
- The server transaction that mutates Pending rows is the only writer of the current activation authorization. The current main-conversation Pending wire accepts `resumeWhenAvailable` (`true` or `false`; enqueue on Homes before V5 takes only `true`) as a mutation command, applies it atomically to the existing Session authorization, and never persists it as a second row-level desired state. Execution-run-targeted input cannot author this Session activation command.
- Explicit `steer_now` requests authorize runtime activation like `send_now`, unless the mutation sets `resumeWhenAvailable: false`. Inactive and offline composer submission preserves that explicit choice and its non-interrupting delivery action. Ordinary `enqueue` and conditional `steer_if_active` requests need an explicit resume authorization. Existing admission, managed-wake policy, and person-Stop holds still apply.
- Receiver-controlled Session input, including causal Session Actions, rejects explicit `steer_now` before creating a Pending row. The typed cause is `steering_unavailable`. Ordinary sends continue through the receiver's delivery policy.
- A person can restart a person-stopped Session through Resume or explicit Send, including an exact host-confirmed plugin Send. In 0.3 development, an Agent acting for the Session owner can use `session.pending.sendNow` with `deliveryIntent: deliver_and_resume` and the exact queued `localId`. The Action follows its existing approval policy. The message stays held while approval is pending. Approving replays delivery of the exact queued message. The daemon compares the row's original queue time with the current Stop and preserves a later Stop as `held_by_person`. The original Pending row retains its identity and content.
- A person's **Deliver and resume** on a blocked message first sets it to `send_now` with `resumeWhenAvailable: false` through `session.pending.action.set`, which takes the block off, and then resumes the Session. If the first step fails, the App says so and starts nothing.
- UI recovery and Agent/MCP/CLI callers share `session.pending.action.set` (`session pending action set` in the CLI). It updates the exact `sessionId`/`localId` through that existing PATCH owner, preserving `requestedAction` when explicitly rearming with `resumeWhenAvailable: true`. The Action uses the ordinary approval policy; unattended managed wake uses canonical managed-role admission and its existing policy Ask. Reset holds retain their separate witnessed reset-start Action.
- Activation stays bound to its exact `requestId` and `requestedAt`. Publisher registration and keepalive prove process presence before Agent admission; they preserve the authorization so a later definite startup refusal can still settle it.
- The Pending activation hint is lossy notification only. The durable server-owned session authorization is authoritative, and the daemon consults it both after a live hint and during one finite reconnect scan.
- In 0.3 development, an owner using an Account token can receive `pendingActivationAuthorization` on the Pending enqueue acknowledgement for the exact input. The app uses that receipt for wake and refreshes the Session when Home omits it. On managed replay, the receipt describes the requested input only when it owns the retained authorization.
- The ordinary Account Pending enqueue acknowledgement includes `managedActivationLocalId` when Home owns managed wake for that exact input. On replay, an incumbent wake for the same Session and admitted placement can cover the queued input without rearming it. A paired terminal sending to its inactive Session on another Account's Machine prepares the same Home-authorized `session.open` Resume used by the app and dispatches it after Home acknowledges Pending. A terminal also uses this Action for its own reachable managed guest once the native runtime is ready. For a managed guest that is still offline or starting, Home Pending retains the input for the existing wake policy or a person's Start. A refusal to admit immediate Resume returns `session_input_target_unavailable` before Pending. A person's own Send or Resume from their terminal lifts their Stop hold on another installation too, as on their own: Home signs `terminalDatabasePerson` into that `session.open` root. It does so only for the terminal's own sign-in without an automation ceiling, and never for a Session, Workflow, or the sign-in made for the other person's computer. Those keep the automation floor and stay `held_by_person`.
- A retained resume recipe may name a replaced Machine. Activation uses the existing authenticated Machine-locality resolver to recognize its successor and targets that daemon without rewriting historical Session metadata. Exact admitted input and managed-wake targets retain their own identities; replacement locality does not retarget those authorizations. An unrelated or unverified Machine remains ineligible to start the Session.
- A message accepted while a runner is ending is plain `enqueue` without an activation request, because its sender still saw that runner. After the proven exit of a stop nobody asked for (a Guard stop, or the end of a runner that cannot go on under a restarted daemon), the daemon re-sends the first eligible row's unchanged `requestedAction` with `resumeWhenAvailable: true` (`guard/actuators/sessionRunnerStop.ts`) in the name of the Account the session runs for, and only if Home names that Account as the session's owner. `sessionInactiveResumePolicy: manual` leaves the row waiting; person-Stop holds still apply. Handoff, archive, agent switch and explicit Stop do not ask.
- The daemon asks in the same way for a runner that died with its machine. When it connects and settles that dead runner (`daemon/sessions/publishOrphanedStartupSessionEnds.ts`), and neither a respawn nor another runner has the Session, it asks once after Home confirmed the end and before it removes the marker. **Only if machine is online** asks too, because the sender saw a running Session; **Never automatically** does not. If Home had already ended the Session, only messages accepted up to the moment Home saw the runner's connection end (`runtimeActivityState: unknown` with its `runtimeActivityObservedAt`) qualify; later ones asked for themselves or went to a Session shown as stopped. An ask that fails, or settings that cannot be read yet, keeps the marker, and the next connect asks again. After a stop there is no such repeat: the row stays queued, unless Home had not confirmed the runner's end. Then its marker is still there, and the next daemon start asks as for a dead runner. A guest's Session needs that guest's own sign-in on the machine. A respawn that gives up does not ask, and a message sent by 0.2 has no admission receipt, so Home does not arm it: both stay queued until **Resume** or the next message.
- The daemon on the session's exact owning machine is the sole unattended starter for modern activation. It re-reads the session and exact Pending row, applies the existing external-session safeguards, and then uses the existing internal automatic-resume port. Retained `user_request` execution authorization identifies the original input; it is not fresh person Resume intent and cannot clear a person-Stop hold. On this unattended path, only the current Pending invocation, after those reads, can restore a Guard-stopped runner; a cached tuple in background spawn options is not current input demand. Both owning-Account and requester recovery retain that distinction, as does automatic Follow intake. The existing person/manager Resume path remains separate. A temporarily unavailable automatic launch leaves activation waiting rather than reporting a terminal startup failure. This mechanism does not take over an external or Direct session.
- A conversation that was only opened from outside Happier is never started for a waiting message. The daemon keeps the message queued and withdraws its start request; after the person takes the conversation over, the running Session takes it in the usual order.
- **A guest's message** (development source) uses this same activation. Someone who may steer a shared Session asks with `resumeWhenAvailable: true`. Home arms it (`armPendingActivationAuthorizationInTx`) only when the Session is inactive, its Machine belongs to the owner and is reachable now, a managed Machine's `wakeOnAcceptedMessage` is not off, and no other request is waiting. View-only people, link visitors and Embed visitors never arm it this way. Home cannot read why the Session stopped, so the owner's daemon decides that from its owner metadata (`mayGuestMessageStartSession` in `daemon/sessions/activatePendingInactiveSession.ts`): a Guard stop starts again; a Stop by a person or by a managing Session does not, on a managed Machine either; a Session that ended by itself waits for its owner. A refusal is the **Keep queued** mutation, not a failure report, because a failed activation blocks the message. When the owner asks for the start of a guest's row, its admission receipt keeps `startAskedByOwner: true` and the daemon applies the owner's rules. The Turn still runs for the message's sender.
- Machine or daemon unreachability leaves the authorization waiting. A typed `broker_unavailable` launch refusal also preserves accepted input and activation while the guest or credential broker reconnects; direct UI wake and daemon recovery consume the same broker-failure classification. Existing reconnect, runner recovery and explicit Resume can continue that input without another enqueue. A genuine terminal start failure is recorded as failed and is not retried merely because a daemon reconnects. When the machine is reachable, explicit **Retry** uses the canonical manual resume action; while it is offline, **Process when online** re-arms the exact authorization. There is no periodic polling, unbounded retry loop, or exactly-once delivery guarantee.
- For an admitted managed wake, the failure writer ignores `runtime_start_failed` while compute is stopped, unknown, lost, or still reconciling a submitted native effect. The authorization and original input remain waiting for the managed policy owner. Its signed reports settle definite Ask or native failures with the managed-start failure codes; ordinary Agent-start failure can settle after compute is observed running.
- A waiting Start keeps its original valid origin when other accepted inputs reorder the controller census. Once Home confirms native Start, the accepted inputs for that wake revision wait for guest registration without opening another Start Ask. A later native Stop or inputs admitted against a newer power intent remain eligible for wake.
- A failed managed-policy census read leaves an existing held invocation waiting. The next successful census can retire a withdrawn or replaced origin; runtime shutdown and explicit operation cancellation still retire it. Approval and native-effect admission revalidate current authority before any power effect.
- Claiming or resolving the exact Pending row, withdrawing it, or choosing **Keep queued** clears that exact authorization. **Auto-resume options** leads to the account preference for future sends.
- Modern delegation requires server Pending Input V2 support and activation capability from the session's exact target machine. Older or mixed components retain the existing direct-wake fallback rather than treating unattended daemon activation as available.

In 0.3 development, a fresh Session whose committed runner reports typed `broker_unavailable` before native open still submits its original input through Message admission. Creation settlement identifies the committed Session; it does not attest native readiness. The same Pending activation owner retains and resumes the accepted input, without another enqueue or a separate first-Send retry loop. Other native startup refusals retain their typed failure result.

The durable banner derives the user-facing state from this ownership: waiting while the machine is offline, waiting while the daemon is reachable, queued without activation, or terminal start failure. Pending owns the payload and exact authorization settlement; the daemon owns unattended process start. A stale failure report cannot replace a later rearmed authorization.

In current development source, a terminal activation refusal also retains
`pendingActivationFailureDetails` on the Session read projection. Its closed
fields name the activation reason, spawn error code and retained-runner
serviceability reason when available. The exact failure CAS stores these facts
in the existing failure column; an ordinary runtime-start failure reports
`runtime_start_failed`. The daemon's existing rejection log carries the same
facts once the CAS succeeds. A stale report cannot replace newer activation
state, and the original Pending input remains in custody. Native error prose,
paths, credentials and input content are excluded. This is source behavior,
not evidence that an already-running daemon or server has loaded it.

The shared server writer stores these closed diagnostic values as a JSON tuple
of failure code, reason, spawn error code and runtime reason (absent optional
values are null). This preserves every fact within the existing MySQL
`VARCHAR(191)` column without truncation, and uses the same representation on
Postgres and SQLite. The owner still reads retained diagnostic objects and plain
failure codes; Session read projections keep their existing typed shape.

The same terminal failure transaction blocks its exact still-unclaimed main
Pending row with `session_input_target_unavailable` and publishes the changed
Pending version and badge. It preserves the failed activation stamp. A row
already claimed, uncertain, or terminal is not rewritten by a late refusal.

In 0.3 development, when Home reports the target Machine offline during a direct CLI Send wake, Send awaits the same exact-input block before returning the admission receipt. Home retains the original input and exposes `session_input_target_unavailable` while it remains unclaimed.

A failed direct UI wake, including **Send now** for an existing durable input,
requests that same typed Pending block through the original Account lifetime.
Home permits this mutation only while the exact main input is unclaimed and
has no provider action. A claimed or uncertain delivery keeps its runtime-owned
disposition. A legitimate pending wake keeps waiting; a failed block request
retains the original visible wake error without an automatic settlement retry.

The existing runner supervisor also settles a definite construction dependency
failure after the startup webhook. It accepts only a failure from that runner's
occurrence, the launch's exact activation stamp, and the current admitted Home,
Account, Session, Machine and installation. Cross-Account reporting uses the
Session requester's recovered credentials. `preparation_pending` and unavailable
plugin catalogs keep their existing recovery path; an optional MCP omission or
the broad `mcp_request_auth_unavailable` diagnostic alone is not a definite
startup refusal. A host continuation refusal (runner exit 78) reaches this same
failure reader before requester custody is released, even though it suppresses
automatic respawn. This observation also runs with
`HAPPIER_DAEMON_SESSION_RESPAWN_ENABLED=false`; explicit Stop still suppresses it.
Only the same occurrence's failed primary Session issue and
exact activation stamp can settle the input. An unavailable Home observation or
stale target leaves it waiting. A generic Agent error without that terminal
runner evidence does not establish a continuation refusal. Runner failure logs
record the exit phase and shared code-only error projection.

Cold requester preparation records a failed phase's allowlisted error class,
code, HTTP status and source frames through the shared code-only diagnostic;
exception messages, response bodies and schema issue text remain private.
A definite cold Machine-admission or Session-read refusal reaches that same
failure CAS using the retained protected Session-owner bearer and held Home.
Reporting it does not require a second successful executable recovery. Home
authenticates the Session owner and matches the exact waiting request stamp;
the failed read grants no execution authority. A stamped live hint supplies
the request identity; a reconnect scan reads it with that same owner bearer.
Unavailable or cancelled reads and stale hints retain waiting custody. The
code-only failure log correlates Session, request and settlement outcome;
unavailable reporting is recorded separately from an accepted failure.
The managed compute guard above still applies.
This is development source behavior and requires a daemon reload.

## Execution-run targets

The current development implementation uses one Pending store with the **Pending Input V3** target contract. A null `targetExecutionRunId` identifies the main conversation; a non-null value selects one exact execution run. Session Pending counters, main-queue reads, and inactive-session activation consider only null-target rows. Target reads, mutations, recovery, and materialization use the exact run resource and report that run's own queue counts.

`SessionPendingMessage` stays the only durable Session input queue. Ordinary and targeted input share one admission owner, one encryption path, one `(sessionId, localId)` identity, one equality-evidence contract, one materialization owner, and one retry contract; the destination is a column on that shared row rather than a second queue, outbox, per-route sequence, or run mirror. Main, run A, and run B therefore progress independently — an inactive destination cannot block another — while Session-wide operations stay Session-wide: publisher loss blocks all affected delivering rows, deletion and erasure cover every row, and queue-position allocation keeps its Session-wide sequence.

When Pending settlement commits a transcript row, that same transaction copies
the exact nullable Run target into server-private `SessionMessage` metadata. The
binding is not caller-authored and is not a client routing projection; it exists
only so terminal `(sessionId, localId)` retries can prove main-versus-targeted and
Run-A-versus-Run-B equality after the Pending row has been removed. A matching
Plain or E2EE retry rejoins the committed result, while a different or
unverifiable target fails with the ordinary idempotency-conflict result. This is
one continuation of Pending identity, not a transcript queue or routing owner.

The one operational routing fact is the strict `recipient` accepted by Session input admission: omitting it means the main conversation, and `{ kind: 'execution_run', runId }` selects one exact run. It is label-free — run titles, Agent names, and historical participant labels are display projections and never enter routing, equality, authorization, or pending acknowledgements. Transcript recipient and sidechain metadata are derived from the admitted durable target, so callers never author two routing facts.

In 0.3 development, native team-member and broadcast recipients have no supported native input route. The send owner refuses them with `session_input_target_update_required` before Pending admission or inactive-session resume; it does not reinterpret them as main-conversation input. A retained `participant_message.v1` envelope reaching primary intake is likewise refused before batching or steer. Main input and the separately admitted exact execution-run route retain their existing contracts.

New targeted input is admitted only after the daemon's cached server contract reports Pending Input V3; it does not fetch a second feature snapshot merely to decide one send. An unavailable snapshot is not evidence that a target is unsupported: it withholds the capability claim rather than publishing a false negative. Pending Input V3 writes and target claims additionally require the exact target Machine to advertise the current target-admission capability (`sessionInputAdmission` revision 2). That advertisement is a truthful statement that the claim, settlement, blocking, reconnect, and recovery consumers are installed; schema support alone is not enough. Mixed or incomplete components fail before a row is created or claimed and preserve the released main-conversation send path. The server remains authoritative: an old or incomplete component receives the operation-scoped `session_input_target_update_required` result without creating a row. A current accepted resolution binds the exact execution run and expected sidechain, fences the current publisher, and commits through the existing Pending transcript owner. Retries must agree with the committed sidechain and request identity. An unavailable target is blocked or rejected on that exact target path; it never redirects input into the main conversation or another run.

### Target classification is the daemon's Run registry

In 0.3 development, a sub-run started by an authenticated Run in the same
Session retains the caller's exact Run ID with its completion report. When the
report policy requests a wake, the host enqueues the report through this same
Pending target, using the terminal event's stable delivery identity. Pending
admission or a matching prior acceptance releases the retained report. An
unavailable Run stays on the exact target lifecycle without waking the main
conversation.

The server stores a structurally valid target without knowing whether that `runId` is current for the Session, so an admitted target row starts unclassified. The daemon Execution Run registry is the only classification authority, and it acts before claim, Provider effect, or transcript settlement.

Classification is driven by the parent Session's existing durable pending-version wake, not by a poller. `ApiSessionClient` observes each canonical pending update, notifies the exact affected run binding, and `ExecutionRunHostBridge.reconcilePendingExecutionRunTarget(runId)` fetches only the queued rows implicated by that wake. The three outcomes are:

- **Unknown stays queued.** No registry entry, a still-loading run, an already-in-progress or superseded resume, resource pressure, transport failure, or another indeterminate resume failure leaves the rows queued and user-discardable. Absence of evidence is never treated as proof of unavailability.
- **A working bounded Run that takes follow-ups consumes its queue.** Its loop claims a steering or interrupting row at once and asks for the next waiting row once per ended turn, before it finishes. What still waits when the Run ends is blocked like any other unavailable input. A steer the Agent does not take waits for the next turn.
- **Resumable-but-unloaded stays queued.** A retained running run for this Session with no live controller is restored through the canonical host-only `ensure({ resume: 'if_running' })` owner while its rows remain queued and visible. This does not authorize terminal recovery.
- **Positively unavailable ordinary input is blocked.** Proof that the target belongs to another Session, is terminal, is bounded with a profile that takes no follow-up, has a cancelled or non-interactive controller, lacks its matching resume handle, or that the canonical ensure/resume owner returns its typed `permanent` classification for unsupported resume moves each ordinary queued row into the existing Pending `blocked` lifecycle with reason `session_input_target_unavailable`. Live retained interaction does not require resumable retention or streaming IO. The broad transport code `execution_run_not_allowed` is not itself terminal proof.

In 0.3 development, explicit recovery of a failed Session-owned bounded Run uses
`session.message.send` with the exact Run recipient and
`requestedAction: { v: 2, kind: 'recover_execution_run' }`, a fresh `localId` and
a message. The closed new intent is retained in the existing Pending JSON field;
ordinary V1 intents remain readable and unchanged. Only this intent requires
the target Machine's input-admission epoch 3. A daemon advertising only 1 or 2
receives `session_input_target_update_required` before admission, with no row.
The bridge binds the one explicit recovery input to the existing target consumer
and calls its canonical `send(resume: true)` owner. Native acceptance commits
the exact user anchor before output is released. A current delivering claim
keeps precedence, and old blocked inputs remain blocked. Bare Ensure still
returns `execution_run_input_required`; `execution.run.send` is not an attached
recovery route.

Blocking is a lifecycle transition on the existing row, not an effect: it performs no claim, no Provider call, and no transcript write, and the row keeps its ordinary Retry and discard actions. No outcome permits delivery to the parent Session or another run, and no preinsert daemon RPC, server-side run table, or client preflight is an authority for any of them.

An explicit bounded-Run recovery that is positively unavailable retains this same
unclaimed Pending block. In 0.3 development, `session.input.result.get` reads its
existing `session_input_target_unavailable` refusal through the exact local-id
lookup, even though no accepted transcript row exists. The lookup projects only
that typed disposition; it does not claim input, launch a Provider or change the
failed Run. A missing or unreadable disposition remains `result_read_failed`.
Main-queue counts and transcript absence do not establish an exact Run's Pending
state. Eligible `recoverable_with_input` recovery continues through the existing
consumer and native acceptance owner above.

An exact Run's `session_input_target_unavailable` block with no provider action
ends that unclaimed attempt without withholding later input from a recovered Run.
After explicit recovery, its current consumer can claim a fresh input while the
original remains visibly blocked with its typed refusal. Recovery never rearms
that original. A previously claimed input, uncertain delivery, or another block
reason keeps the ordinary predecessor ordering above.

Reconnect and restart recovery reuse exactly this path: the same registry and the same Pending row, reached through the ordinary wake, with no recovery queue or polling worker. A target row that exists before its run controller does is classified when the wake arrives.

A Session's start and reconnect read its snapshot, which names the Runs with waiting messages. They only pass that on: `notifyExecutionRunPendingTarget` returns at once, and nothing in the start, the snapshot or the change cursor waits for a Run. Reopening a Run needs the started Session, so a start that waited for it would never end. The Run host works on the messages once the Session's controls are there. A notice that fails, for example because Home did not answer, leaves its messages queued until the next notice or snapshot names that Run.

### Waiting for an exact targeted turn

`reply: 'wait'` on a targeted send extends the existing Session wait coordinator above Pending. In the CLI, use `--reply wait` or its `--wait` shorthand. It binds the admitted `(sessionId, runId, localId)` to the retained runtime's exact sidechain, turn, and occurrence evidence. Parent-Session idle, a sibling run's completion, and a generic or terminal run status never complete it, and it does not call `execution.run.wait`. A timeout stops only the observation — it does not cancel, discard, or replay the admitted input.

For this observation, the bound Session host
or the host holding the original requester's admitted Account custody reads the
same canonical current/last input-turn projection as Run Get, including after
Ensure replaces the runtime occurrence. With that custody, a standalone or other-Session sender
uses that requester's Home and read authority, with currentness checked before
and after the read; it cannot borrow another Session's local RPC authority.
Historical
transcript fallback selects `scope=sidechain` with the admitted input's exact
`sidechainId`; omitting scope selects the main conversation. Only correlated
terminal evidence settles that fallback; absent evidence remains unknown.
Active streaming text is not terminal evidence even when it carries the exact
input identity; completion needs the owner's completed state or `task_complete`.

`SessionInputAdmissionResultV1` reports the outcome as `accepted`, `alreadyAccepted`, `rejected` with a `SESSION_INPUT_ADMISSION_REJECTION_CODES_V1` code, or `outcomeUnknown`. `outcomeUnknown` retains its `localId` together with a bounded admission code so the caller can reconcile the exact input through the ordinary retry identity; nothing collapses it into a codeless failure, and no wait table, receipt ledger, or per-run completion counter is added.

Recovery after activation uses ordinary Pending state. A failed or uncertain target delivery is observed and retried through the same queued/blocked lifecycle and `localId` identity as main-conversation input; there is no rollback ledger, dual writer, or compatibility mirror for target rows.

The authenticated author and admission receipt survive target preparation and acceptance. Machine-authored input retains its null Account author, including when explicitly sent as new. Editing content or changing the requested action clears prior equality evidence so a later admission cannot reuse evidence for a different request.

In 0.3 development source, direct materialization and socket delivery preserve the
validated `inputAdmissionReceipt` through canonical and legacy message bodies.
The host queue consumes that original receipt, not reconstructed display facts.
Required Follow originals use the [runtime preparation recovery](runtime-core.md)
path for transient Home source reads, retaining their exact Pending identity;
definitive refusals keep the existing terminal settlement.

Terminal Session Follow inputs carry their verified host `sourceTurn` in that
same receipt and use the existing destination-scoped original input identity.
Provider acceptance and the Follow ACK settle that exact Turn without consuming
an unrelated transcript prefix. A late native ready marker therefore reuses the
accepted Turn original rather than creating another terminal input. Final-result
hydration uses its exact transcript anchor, not a scan of transcript or Pending
custody to decide whether a terminal update was already delivered.

The original's stored delivery and receipt are immutable. Each admitted private
rule witness retains only its selected `wake` or `next_turn` vote for that exact
original and rule version. At intake, the server merges surviving private votes
with current ordinary/manager policy and projects `effectiveDelivery` separately.
A downgrade can withdraw a prepared wake without discarding the original: a
current quiet selection still joins the next natural turn. A null selection
cannot cause a provider effect, even when accepted custody remains readable.
New offers must request the current effective mode before the Pending owner
can reuse an existing row, so replaying an old wake offer cannot trigger an
inactive resume after a downgrade. The same original can still be offered for
natural-turn intake without rewriting its earlier receipt.

Configured Execution Run and Workflow Run Follow inputs retain their exact
terminal occurrence id or Workflow revision in that receipt. The existing
destination observation returns an `admitted_run_input`, rather than inventing
a parent Session frontier. The host rechecks that custody before rendering a
Run-result reference at provider dispatch. Wake originals start a turn; quiet
originals join the next real input. Neither executes the stored notice text as
a command. The same provider-acceptance owner settles the exact Run cursor;
the Follow ACK names that original and cannot advance it before native input
acceptance. Replays reuse the admitted input identity, not a new Pending path.

These are development contracts. Target support must be negotiated independently of the existing Queue V2 support; older main-conversation clients continue using the null-target path.

## Human authorship in development

An ordinary CLI terminal uses Account Pending for direct Session Send. Home
authorizes the Session relationship and checks the owner's exact Machine
binding before writing. A missing binding returns
`session_input_machine_binding_unavailable` to the owner. This leaves
Session history readable and allows a new Send after access is restored.

A shared Session editor or owner can Send with `reply: wait` from a paired
terminal. The CLI observes the exact admitted original using the submitting
Account's socket and reply reads. Home wakes that Account when a terminal
outcome is committed for its original. The caller's observation budget covers
Pending delivery and the reply. Expiry returns `session_reply_timeout`. If Home
refuses sign-in during a Pending or Reply read, observation ends with the
sign-in failure. Both outcomes leave accepted input in place.

The authenticated input-admission receipt records who submitted an accepted human input. Pending admission derives it from the request's Session access decision, resolved once before publication locks. Authenticated queue edits and delivery-recovery mutations retain that admission through their transaction; access withdrawal refuses the next request. Direct authenticated input uses the same admission builder; runtime observations and transcript-only Voice writes do not become human-authored merely because their message role is `user`.

`SessionPendingMessage.authorAccountId` and `SessionMessage.authorAccountId` are nullable relational projections of that receipt. The committed projection supports historical-contribution filtering before Session pagination. It does not grant access, assign responsibility, create a participant roster, or enroll anyone for notifications. Pending materialization and provider-anchor rejoin retain the original receipt and refuse a conflicting non-null author projection. Deleting an Account clears its foreign-key projection while preserving the immutable receipt.

Authenticated page, Pending, and realtime projections use the same Account display-profile leaf. A historical author need not retain current access for another authorized reader to see the byline. A deleted Account has a null profile; missing or invalid admission evidence has no Account attribution. Public/external transcript projections keep their separate coarse actor contract and do not disclose this Account identity or profile. The additive wire field distinguishes an omitted `accountActor` from an explicit null: an older producer's omission preserves previously known metadata, while a current null retracts it.

After deploying the current writers and the nullable-column migration, run the provider-neutral backfill against the explicitly selected database from `apps/server`:

```sh
HAPPIER_DB_PROVIDER=sqlite DATABASE_URL='file:/absolute/path/to/happier-server-light.sqlite' pnpm run session-message-author:backfill
```

For PostgreSQL or MySQL, select `postgres` or `mysql` and supply that deployment's connection URL. The command keyset-pages bounded batches, validates receipts through Protocol, resolves surviving Accounts, and fills only still-null projections. It prints aggregate counts and exits unsuccessfully on a non-null disagreement. It never repairs the receipt from the author column. Stop unsupported older writers before the cutover; if one wrote during the transition, rerun after it has stopped. Enable Lane 09's author-based personal scopes only after the audit succeeds. An interrupted backfill may safely restart; it has no persistent worker or checkpoint.

Migration reconciliation and retained-database requirements remain in [Compatibility and version skew](compatibility.md#migration-history). These are development contracts, not certification of a released upgrade or the composed browser/native authorship journey.

## Automation input cancellation

In current development, authoritative Automation Run cancellation uses the same exact-input cleanup for existing and newly created Sessions. Once the canonical new-Session result is known, the Automation executor registers that Session for cleanup, including while waiting for the admitted input's final result. The existing pending adapter retires only the Run-derived input; if the server reports that exact pending row is absent, it asks the Session runtime to cancel only the active turn whose input identity still matches. A different, finished, unsupported, or unreachable turn never causes broad Session cancellation.

Ordinary claim, lease, or worker invalidation does not authorize this cleanup. Cancelling a Run preserves the produced Session and its history; it does not delete the Session or cancel unrelated later input. Automation Run settlement remains authoritative for any uncertain effect.

> **Superseded attempt-design record (2026-07-14).** Queue V2 is the only active pending-delivery system. `attempt_v1` will not be activated: its runtime/protocol branches are removed after the live exact-selector contract is extracted, and its schema/migrations are squashed or forward-contracted from bounded persistence evidence. Current authority and markers: `../remote-dev/.project/plans/pending-delivery-attempt-v1-and-session-lifecycle-reliability-unification.md`. Everything below this notice is historical design evidence, not implementation or cutover instruction.

## Historical attempt design

Pending Queue V2 remains Dev's released durable payload, ordering, delivery-state, and compatibility owner. The following describes the abandoned admission-off attempt proposal.

## D0 owners

- Enqueue chooses `tag_queue_v2` or `attempt_v1` once. A retry must preserve the persisted selection and cannot change protocol.
- `packages/protocol/src/sessions/messages/pendingDeliveryAttemptV1.ts` owns bounded public attempt identity, strict claim selectors, the pure transition table, exact active-coordinate helpers, automatic-retry classification, and derived presentation.
- `apps/server/sources/app/session/pending/pendingDeliveryAttemptEnqueueSelection.ts` owns the pure fail-closed selection decision. It is intentionally unwired and hard-disabled in D0.
- `apps/server/sources/app/session/pending/pendingDeliveryAttemptAuthorization.ts` maps bounded human actions onto Dev's existing session access levels.
- Dev Agent/plugin runtime architecture remains under `apps/cli/src/agent/**` and `packages/plugins/**`. D0 adds no runtime or provider adapter.

No writable coarse attempt state exists. Presentation is derived from retained attempt facts and row disposition.

## Feature boundary

`sharing.pendingQueueV2` and `sharing.pendingDeliveryState` remain the released queue and July delivery-state compatibility gates. They are not attempt admission.

There is one attempt gate: `sharing.pendingDeliveryAttempts`. It is server-represented, fail closed, depends on Pending Queue V2, and is advertised disabled in Dev. There is no second claim gate, per-session floor, promotion/cohort gate, or provider capability gate.

## Pure attempt lifecycle

The canonical path is:

`reserved -> write_authorized -> custody_observed -> accepted`

- Custody is nonterminal and is never acceptance.
- `handoff_acknowledged` is terminal but observably weaker than `accepted`.
- Possible-write failure becomes `ambiguous`; it cannot automatically retry.
- Only explicit pre-write `retryable` may automatically retry.
- Pre-write cancellation, provider cancellation request/result, owner ambiguity resolution, and hide/mark-handled remain distinct.
- Handled presentation retains the terminal outcome and replay fence.
- Every transition checks exact attempt identity, expected revision, and predecessor phase.
- Repeating a terminal command is rejected by revision or phase without mutation.

The public command union includes every accepted kernel command, including the payload-bearing `record_provider_cancellation_result` command.

## Selection and coordinate invariants

Claims use exactly one selector:

- `{kind:'head'}`; or
- `{kind:'exact_target',localId,ownerAuthorizedOverride:'send_now'|'steer'}`.

Exact-target selection carries no reorder or substitution field. D1 must prove the transaction either claims that exact row or fails.

Only one attempt id may occupy the session coordinate. Reacquiring the same id is idempotent; a competing id is rejected. Terminal release clears the coordinate only when it still names that exact attempt, so a stale completion cannot clear a successor.

## Human authorization

- Viewers may inspect derived state.
- Editors may enqueue, edit, reorder, discard, restore, cancel before write, dispatch, steer, and interrupt.
- Only the actual session owner may request provider cancellation, hide/mark handled, resolve ambiguity, or authorize duplicate-risk resend.
- Unknown action values and shapes fail closed.

These human permissions never substitute for the future runtime incarnation, claimant credential, revision CAS, or provider evidence.

## D1 and later boundaries

D1 will add the attempt child, `Session.activePendingAttemptId`, portable transaction/CAS behavior, and the physical `status='attempt_queued'` fence across PostgreSQL, SQLite, and MySQL. Public projection will continue to report retained attempt rows as queued. Admission remains off.

R0 later consumes the separate Runtime Activity authority's typed revision-bound decision and the reviewed runner-incarnation binding. Pending must not create its own Activity timer, infer Activity from foreground turns, or mint rival supervisor/generation authority.

D2 integrates exact attempt context through Dev's Agent/plugin runtime owners. D3 converts callers and UI. Released delivery-state writers and compatibility paths remain until their reviewed cutover corridor replaces them.

## Explicitly absent from V1

V1 has no receipt history, provider evidence journal, provider capability ceremony, numeric protocol floor, promotion cohort, second claim gate, caller-local admission switch, mutable row-level attempt lifecycle, provider branch in shared core, or automatic resend after possible write.

Secrets, raw provider evidence, content, and credentials never belong in public state, logs, metrics, transcript metadata, or UI.

## Managed forwarding wake (0.3 development)

Finite CLI/agent Machine forwarding declares runtime demand to the shared
reviewed wake owner and waits for the enrolled guest before dispatching the
original work. Public Action Send requires the guest runtime before it can enqueue
input, so every Send kind uses that shared wake before dispatch. After enqueue and
ACK, Pending retains its accepted-input activation owner. Passive list/get
operations do not request power. See
[Managed runtime demand](actions.md#managed-runtime-demand-03-development).
