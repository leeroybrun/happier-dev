# Deployment

## Git-integrated Deploy from a Brokerless Home (0.3 development)

Create a standard Environment for an existing Account-owned Git Project with
`deployments.environments.create`. Set `controllerMachineId: null` and supply
`name` and `definition: { from: 'repository', ref }` with the usual `serverId`,
`requestKey`, `projectSourceId`, `purpose`, `protection`, and `deployerMode`.
Home writes the Environment content as a private Artifact, including on an
encrypted Account. The request has no client Artifact reference.

The Environment can link a Git-integrated Vercel, Railway, Cloudflare Pages, or
Cloudflare Workers target.
The Account explicitly saves an owner-only API credential with
`always_on` / `api_deploy` consent and supplies its resource ID and revision to
`deployments.targets.check` and `deployments.deploy`. To link the checked target,
pass the returned `provider` inside `hostedProvider: { t: 'plain', v: provider }`
to `deployments.targets.link`. Home stores this disclosed provider metadata and
the deployment Receipt in private Artifacts, including on encrypted Accounts.
Previously disclosed content stays readable after a controller is assigned.
New Machine-prepared content follows the Account's encryption mode.

Hosted target forms can page through provider options before checking a link.
Send the same hosted check payload to `POST /v1/deployments/targets/check`
with `fieldPath` and optional `query` and `cursor`. Home returns `options` and
an optional `nextCursor`. Option values retain the provider's native shape,
including Railway service coordinates and Cloudflare Worker selections.

On metered Homes, the free tier can use this API-only path within its monthly
hosted ingress allowance. Target checks and option reads are free. The path
requires no Machine enrollment and uses no Managed Server slot.

The compact deploy Action takes `serverId`, `environmentId`, `targetLinkId`,
and `hostedCredential`. The branch, commit SHA, reason, and request key are
optional. Home checks the credential revision and consent before admitting one
Receipt and waking the deployment worker. A newly queued deploy or eligible
prepared rollback debits one hosted ingress event on metered Homes. Retries with
the original request key return the same Receipt without another debit. Approved
Session Actions carry the requester's signed Account context into this admission.

Redeploy and Deploy Again use the runtime link's credential pin and the source
ref from the prior Receipt. Hosted rollback passes the same four required
fields as deploy, plus the prior `deploymentId`. Home uses that Receipt's native
deployment ID. The worker writes the provider deployment ID, observed URLs and
failure facts to the Receipt consumed by deployment history and detail.

Vercel defaults to the linked project's branch and Cloudflare Pages defaults to
the selected environment's configured branch. Pages accepts a branch deployment.
Railway defaults to the service's Git integration ref and accepts a commit SHA.
Cloudflare Workers accepts a branch or commit SHA and defaults to the linked
branch or the Source repository's default branch when available.

## Account erasure (0.3 development)

`purgeRetiredAccountDeploymentGraphInTx` owns deployment cleanup for whole-Account
erasure. Erasure asks this owner for a read-only precondition before retirement,
then calls its purge after external blob cleanup and before Artifacts and Machines.
Erasure itself deletes no deployment rows.

Only queued or running work blocks the deletion of the Account's own deployments.
An app that still runs on a computer or at a hosting platform doesn't, even when
that computer is offline, a teardown failed or a deploy is waiting. The purge
reports it instead of waiting for proof of removal. Before the person confirms,
the preview's `remainingDeployments` lists each target with its kind, its Machines
on a computer, and the Project name the Home already stores. Clients add the
Environment and target titles from the Artifact headers they can read. An
administrator who deletes someone else's Account gets one general sentence and
no list. Afterwards, `deploymentsMayRemain` on the result
repeats that something may still run. Once the Account is gone, its computers
can't sign in for it, so nothing cleans these apps up later. Both texts say how
to remove them by hand. To have Happier remove an app, the person deletes its
Environment before the Account. Successful teardown allows the Account’s Environment and settled
history to be erased with it, including stale Deploy grants and references to a
revoked Machine. **Detach and keep running** releases Happier’s custody, including
after a failed teardown or a disconnected provider credential. Detach works
without the provider credential and leaves the provider resource running.
The Account that owns the Project Source can also detach when its own placement
Machine has been revoked. Detach releases Home's management records without
sending a stop or removal command to that Machine.

Before confirming their own Account erasure, the person sees each shared
Environment that will be deleted and the number of other members who will lose
access. The Home’s preview reads the Account’s shared Environments and counts
their active audiences. The client opens the names from the selected Artifact
headers, including for encrypted Accounts. The same typed facts are available
in the CLI or agent’s approval preview.

The purge deletes the Account’s own deployment records and their access grants.
On Team Sources, delete the Environments you created before erasure. Their history
and analytics go with them. On surviving Environments, the creator takes over
your retired Targets, removed Domains and chosen deployers, preserving receipts,
Target lineage and selections. Erasure clears references to your private Artifacts
on removed Environments, Targets and Domains, leaving their history readable
without those details. Live records still block erasure if they need your Artifact.
Live Targets and Domains you added to a live Environment also block erasure.
On removed Targets and Environments, erasure clears references to your Machines
while preserving Target history and receipts. A live Target on your Machine
in a surviving Environment still blocks erasure.

A Team admin can replace setup and defaults backed by your Artifacts. Erasure
returns `source_sharing` unless the Team is archived with no other Source reader,
or the Source is deleted and either all Environments are yours or none are.
If you authored Environments there, every Environment on the Source must be
deleted before erasure can remove that shared content.

Running work still blocks erasure. The purge refuses when an independently owned record would
lose an active Automation binding or a required graph reference. The HTTP 409
response `account_erasure_deployment_cleanup_required`
carries a typed blocker and an owned deployment, Environment, target, Source or
Artifact reference when available. The public Action result carries the blocker
and its typed `nextAction` for clients including the CLI. Settings names the
Environment, target and hosting platform from the Account’s readable deployment
records. The refusal never names another author's target. For running work, the person
can open the deployment and stop it, which also clears a receipt left running by a revoked Machine.

Settled Receipts belong to their Environment's history. Erasing the requester
clears their attribution. Erasing the Account that owns a settled Receipt's
private Artifact deletes the Artifact and clears the Receipt's content reference.
The retained header records the operation, outcome and dates. Receipt detail
shows that the private details were removed. Failed private-object cleanup
leaves Account erasure pending so it can be retried.
A surviving receipt can also lose a pointer to an erased receipt. A retired
preview loses its preview identity when its template, repository or Target is erased.

For Hosted Product Analytics, retirement closes ingest admission before clearing
the partition of each retiring Environment. A partition is identified by its Project
Source and Environment, so it doesn't follow the Source's creator. Deleting an
Environment also clears its partition. ClickHouse enforces a write deadline on
each new insert. If an insert loses its response, erasure waits for its terminal
query record or for the deadline to pass with no matching running query on the
same single-node store. The configured user needs visibility into its own
queries in [`system.processes`](https://clickhouse.com/docs/reference/system-tables/processes)
and [`system.query_log`](https://clickhouse.com/docs/reference/system-tables/query_log).
An older insert without a provider-enforced deadline still needs a terminal record.
An event retry uses the same query status check. Once the prior insert can no
longer write, the retry skips stored rows and carries forward the original
charge for each row it still needs to send.

After teardown and sharing withdrawal, either Account can erase first. If the
Environment owner goes first, their Receipts disappear with the Environment
and the other Account keeps its own Artifact until it erases. In-progress
Receipts still require their Artifact and can block erasure. The 0.3 development
server migrations make both requester attribution and Receipt content custody
nullable. Clients on the same cut can read the retained header without an
Artifact. If the Artifact is deleted while a deployment is running, a person
with Deploy access can still select Cancel. The Receipt records the outcome as
unknown and releases the in-progress slot.

## After Deploy Workflow completion (0.3 development)

An After Deploy Workflow sees a committed outcome and the database time of its
Receipt transition. Home publishes success, failure, settled cancellation, or an
unknown outcome recorded by recovery. A pending Cancel keeps the Workflow
waiting while the child is active. A recovered unknown outcome leaves the
Receipt open to reconciliation. A later known outcome is a distinct occurrence.
Re-delivery of an occurrence rejoins its original Run.

## Author a Key flow from a measured route (0.3 development)

In an Environment's telemetry route list, **Add check** opens the existing
Monitoring editor with the Environment, observing Machine, emitted service,
HTTP method and route filled in. The editor starts with p95 selected. Choose
the window and threshold before saving. The installed telemetry check kind
validates the finished draft and the Monitoring source stores the saved check.
If the collector Machine belongs to the Account saving the check, it runs the
check. If another Account owns the collector, **Check from** uses an available
Machine on the saving Account. That Machine reads retained measurements from
the selected collector through the Environment’s existing Home-authorized
read. Connect a Machine on your Account if setup cannot find one. The saved
check uses the existing health observer for cadence and retained results. In
Monitoring, **Check now** runs the saved kind's Action on demand. A retained
trend can contain older populated intervals even when the current window lacks
traffic. The latest result's window and reason describe that evaluation.

## Browser exception setup (0.3 development)

“Add telemetry to this app” supplies the agent with copyable app code in the
existing setup brief's evidence. The agent adapts the global `error` and
`unhandledrejection` listeners and `POST /api/telemetry` Web Request handler to
the app's framework. Install listeners once, preserving the app's own handlers.
Static-only apps need a server/edge route or an existing error integration.

The browser sends only exception fields to its own origin. The app route uses
the existing P6 server-side collector settings, stamps the served browser build's
`service.version` and Environment, and forwards structured OTLP logs through the
existing receiver. Never expose collector authentication in a browser bundle or
Session. Apply the app's existing ingress/body/abuse policies to this public route;
an Origin check alone does not authenticate visitors. Reporting is best effort:
forwarding failures return an empty failure response and never break app handling.

Exceptions must be selected on the Environment. Ingest owns redaction and grouping
once; the native issue writer and Team Collection sharing remain unchanged. For
minified evidence, investigation uses the matching release's repository/build and
local source map. Missing or mismatched builds remain unsymbolicated; there is no
source-map upload service. Verify setup with a controlled throw and rejection
outside spans, then inspect the selected occurrence and its release.

## First repository deploy (0.3 development)

Before proposing a new checkout, Deploy confirms an apparent absence with the
Home. This lets it reuse a matching checkout registered by the CLI or another
client while the app is still waiting for that row's update.

The app's Environment Deploy gesture joins the pending read of its exact Source
before preparing a local checkout. When the controller has no matching checkout,
the gesture runs the existing `projects.open` Action before dispatching
`deployments.deploy`. It uses Open's destination suggestion and input builders
and the person's ordinary destination review. If Projects Open finds an
occupied destination before making changes, Deploy tries the next suggested
name (`app-2`, `app-3`, and so on). Other refusals and uncertain outcomes stop
the sequence. When the typed Projects Open refusal names an
unsupported hosting provider, the Deploy panel includes its display name.
The app skips automatic checkout for stored definitions and provider Git
integration. The published Git path still requires a clean checkout of the
revision on the controller so it can match the reviewed commit to the published
repository. Deploy never opens a checkout internally.

A deployment receipt begins after Deploy is admitted. When a direct deploy
Action needs a checkout, its refusal returns the complete `projects.open` input
for that Source and Machine, with a destination suggestion that skips folders
already on the controller. Deploy skips old checkout
records whose directory or repository is gone and can use a replacement
checkout registered for the same Source revision. A branch deploys as pushed:
Git fetches it from the Source's remote without moving the checkout, which needs
no hosting account. The checkout's own branch is used when it holds commits that
aren't pushed, or when the remote has no such branch. When the remote can't be
read, a branch known to be pushed is refused with the cause, so an older commit
is never deployed unnoticed. The Deploy an app wizard
shows the Projects Open review in Setup. After Open succeeds, it resumes Deploy
for the saved Environment and runtime link. From the Environment page, the
person can run Projects Open and then retry Deploy.

## Declared platform plans (0.3 development)

The optional `deploymentTargets[].plans` contribution carries provider-authored
plan facts: `id`, `title`, an optional structured `price: { amount, currency,
unit }`, `facts: ({ label, value } | { label, price })[]`, optional
`included: string[]`, and `source: { url, checkedAt }`. `checkedAt` is an ISO
calendar date. Every `price` uses the shared `ProviderAmountV1` shape
(`packages/protocol/src/common/providerAmountV1.ts`), which Machine provider
prices also use. The schema refuses a fact labelled `Price` and any text fact
whose value writes money ("$0.30 per 1M"), so a manifest states every price as
data. A starting price with usage on top is the plan `price` plus priced usage
facts.
The contribution schema owns this closed shape; the normalized target consumes
the same schema. Omission leaves existing targets unchanged. These are dated
public facts, not a quote, live pricing feed or price calculator. Render only
declared facts and retain their source and checked date. The shared cost presenter
(`formatDeclaredPlanPrice`) is the only formatter of `price`. The plugin owning the
target owns updates to its facts.

Matching Protocol, SDK, deployment-protocol and bundled declarations reload
together under the unpublished 0.3 direct cut; earlier strict development readers
reject `plans`. No released wire epoch, authority, migration or adapter changes.

## Describe your app auto mode (0.3 development)

Auto mode has one catalog owner and one validation owner shared by the Deploy an
app dialog and the `happier:deploy` Session skill. The
`deployments.suggestions.catalog` Action composes the current starter and catalog
app listings, deployment target facts, Stores, Machines and their readiness,
connected-account metadata, and forge descriptors. A Store is a managed database
data target that declares its engine (`dataV1.database.engineId`, for example Neon
and Supabase for PostgreSQL), offered by its target id, engine and title; a
suggestion's `data: {kind: 'store'}` names that target, and the build Session
creates the database through the target's own data Actions. A platform target's
availability comes from the connected service its inspect Action's `credentialRef`
purpose declares (`readPluginActionCredentialPurposeV1` in `@happier-dev/deployments`,
used by both hosts' catalog ports): `available` when the Account holds any
connected account for that service, `needs_connection` when it has none, and
`unknown` when the connected-account read failed. Where it runs' Connect uses the
same rule (`holdsConnectedAccountForService`): a broken account needs a reconnect
from its attention state, never a second connection. For `needs_connection` the
dialog's card says "Connect <platform>" and its build brief adds the connect step;
the `happier:deploy` skill guide tells the agent the person must connect the
platform before the first deploy. A target that needs a connection stays
offerable. Each source remains owned by
its existing registry, Machine, target, connected-account, or SCM plugin owner.
The catalog is a snapshot held by the caller for the suggestion round. The dialog
rereads it once on the first follow-up after the Account's connected accounts
change (a connect, a removal, or an account breaking or being reconnected); later
follow-ups reuse it.

Suggestion catalogs read app summaries without fetching template bodies. Choosing
a catalog app reads the selected template and uses the registry's normalization
result. If it needs review, the dialog shows the affected fields and opens the
pinned Store listing for Review. Template preparation Actions return
`template_needs_review` with field diagnostics and the pinned
`registries.items.read` request in `details.nextAction`.

A confirmed catalog Create on a Machine retains its terminal Action result
through the reviewed first Deploy. Once the Environment has been saved,
terminal progress can carry its Project Source ID even when a later
step is refused. Earlier progress can omit the Source ID. If the reply
is lost, the wizard observes the original Create by request identity.
If that result still cannot be
confirmed, it links to the known Environment or Receipt when possible, or
to Services on the selected Home, so the person can check before creating again.

For an existing Project, Setup looks up the Environment name and protection on
the selected Machine or platform before Create. A match opens that Environment
so the person can continue there. If a previous Create saved the Environment
and Link failed, Setup can open the unlinked Environment on its controller.

Saving a token alongside a Saved Secret publishes the connected Account profile
after the credential and resource commit together. Configure waits for that
exact connection before loading provider choices. If the profile is unavailable
or doesn't contain the connection after a foreground read, Retry reads the
profile again without saving a new token. Platform configuration keeps an unavailable
options read within its field and shows the refusal's recovery. An unavailable
Machine or missing option reader leads to Machines so the draft can be resumed.
An empty provider choice can be retried from the same field.

The UI obtains forge descriptors from an own reachable Machine through the same
Action with `{ projection: 'forges' }`. This projection reads only the activated
SCM publishing-provider owner; the other catalog collections stay empty and no
registry, connected-account, Machine inventory or setup-plan reads run. A failed
publisher read retains its typed code in the `forges` issue. The default `{}`
input continues to compose the full catalog.

The dialog uses a `no_tools` run on the first eligible Machine whose Agent can
run the `deploy_suggestion` task. An explicit Agent that the Machine catalog
knows cannot enforce `no_tools` produces the existing runner-unavailable result.
The run's working folder is that Machine's
home folder, which always exists; nothing is created on the Machine for it. An
online Machine whose record is still opening (no name or home folder yet) is not
called unavailable: the suggestion waits on the Machine owner's update
subscription until the record opens or settles unreadable, and Stop ends the
wait. Its input contains the person's description,
the catalog snapshot, and, when variable metadata is supplied, names with secret
flags rather than secret values. When the catalog is read for a suggestion while
the app shell still owes registry sources (`registrySourcesPending`) and no
enabled starter source is known yet, the read waits until one is known or that
fact settles, so starters supplied by a Machine are not dropped. The wait and the
registry lists call the same selection predicate (`selectRegistrySources`): built-in,
plugin and received user sources, enabled only. A Machine still owing its sources
can only add more of a known kind, so it does not hold the read up. The wait reads
the registry-sources record as received and never waits for that record itself;
the catalog read fetches it.
The run can return typed questions in the existing transient question shape. The
result schema given to the model, which the run also enforces before the check,
offers selection bounds on multiple-choice questions; on single choice it admits
only bounds that restate it (minimum 0 or 1, maximum 1). That rule is
`SingleChoiceRestatedBoundsV1Schema` in the question owner, and the check strips
the same bounds through `omitRestatedSingleChoiceBoundsV1`. The
dialog renders those questions in its existing form, and an answer starts a new
round against the retained snapshot. When a result has both questions and checked
recommendations, **Skip** reveals those recommendations without starting a run.
A connect explicitly rebuilds the catalog.

The runner is the `deploySuggestionRunnerV1` setting, the background-task runner
picker that Settings shows as "Agent for app suggestions". When a suggestion run
fails on a usage limit, the failed step says the limit, names the Machine it ran
on, and renders that same control for the next Try again. While the stored choice
is Auto, the picker opens on the runner that hit the limit, so its Runs through
choice lists that Agent's other routes. Picking one writes an explicit runner
through `settings.set`; nothing is written until the person picks, and Auto never
reads quota to route around a limit.

Both hosts admit the model result through one validator,
`validateDeploySuggestionV1`. The dialog calls it directly against the snapshot
it gave the run. A Session agent calls `deployments.suggestions.check` with
`{ suggestion: { recommendations: [...] }, description? }`: the Action reads the current
catalog itself through the same composition as `deployments.suggestions.catalog`,
because an agent cannot echo the whole catalog back as tool input (a live catalog
measured 131 KB, almost all of it catalog apps). Its result carries the catalog
it checked against, with catalog apps kept only when a surviving card names them,
for the transcript cards and the dialog they open. The check's input is strict
and typed by the recommendation schema, so an agent reads the shape from the
Action spec. A bare array, a wrong shape, or a recommendation missing a field is
refused at admission with `invalid_parameters` and the issue path (for example
`['suggestion']`), and the agent corrects its call. One schema-invalid
recommendation refuses the whole check rather than being dropped. In the dialog,
the run's result contract enforces the same schema before the validator sees the
result. Every recommendation requires a `title` (a few words, the card's title)
and a `why` (one sentence on why it fits, the card's second line), so a card names
the setup in the person's terms instead of by ids; the price scan covers both.
The validator then drops unknown ids, price text, and incompatible
source/target/forge pairs, and returns the validated recommendations, dropped
reasons, and any questions. Model questions are external input: single-choice bounds that only
restate single choice (minimum at most 1, maximum 1) are removed before the
shared question schema admits them, and a question it still refuses is dropped
with a typed `droppedQuestions` reason. When nothing is left, the dialog keeps
those reasons under Details. Cards are rendered from that checked result and the catalog facts.
No model-written price is displayed.

Target plugins declare dated plans with a public source URL. The catalog carries
each target's declared `plans` for the model to read. Setup cards in both hosts
take a target's plans from the Account's own deployment-target declarations, by
the recommendation's target id, never from the catalog a check result carries. Cards, Where it runs and Review render them through one plans
component: the shared cost presenter prints every structured price and the
checked date, and the other facts print as declared. Review alone adds a `Your plan` line, because the connected account is
chosen after Where it runs. When the selected Vercel or Cloudflare account exposes
a provider plan through its existing `quota()` read, the UI matches that name to a
declared plan by id or title, ignoring case and separators. Cloudflare reports
`Workers Paid`, which matches only the Workers plan id `workers-paid`. An absent
or unmapped plan leaves the declared facts visible without that line. The plugin
plan-id mappings are exact and are confirmed against live responses only at the
release check for account plan lines.

`Use this setup` routes through `applyDeploySuggestion`. A starter or scratch
recommendation uses the existing forge compatibility read, defaults to GitHub
when it is an offered choice, and creates the repository, Source, and Project
through `projects.starters.create`. The Project opens at the accepted checkout.
The existing `sessionHandoff` seeds the ordinary New Session composer with
the person's description, byte for byte. `renderDeployPlanBriefV1` provides the
reviewed setup in the composer's evidence attachment. The person starts the
Session by sending the message. The Session runs the Project's scripts, creates
and deploys a preview Environment, and checks health. The preview guidance
(`DEPLOY_BUILD_PREVIEW_RULES_V1`, also in `references/create-app.md`) uses
`projects.list` on the Session's Home to find the checkout for the Session's
Machine and working directory. The checkout's `sourceId` becomes the
`projectSourceId` for the non-production, standard-purpose Environment. Only when
the chosen target is Own server does the brief add
`DEPLOY_BUILD_PREVIEW_OWN_SERVER_RULES_V1` (the guide labels it Own server): an
own server deploys the repository's Compose file, so the agent adds
`compose.yaml` when the starter has none, and the brief shows the admitted
`deployments.environments.create` input with that Compose file and the Machine as
controller and first target.
Review shows the observed preview URL and health. Production remains the
person's ordinary reviewed step. A catalog-app recommendation and the dialog's
existing repository, image, and Compose doors are pure deploys and continue to
the existing Where it runs flow without a build Session.

Back on the creation review returns to the suggestion cards, kept, with no new
run. That holds while the draft is still the chosen setup: its starter, or no
starter for a scratch setup. A starter the person then picks by hand is not that
setup, so one decision in the New app screen (`suggestionForDraft`) makes the
review read as Describe, Create send no plan brief, and Back return to the source
step.

The built-in `happier:deploy` skill points to `references/create-app.md` on
demand. That reference uses the same catalog, native Session questions, check
Action (which takes the person's words unchanged as its optional `description`;
Use this setup opens the dialog with them, or with an empty description the
person fills in when the call carried none), cards, starter/scratch creation, and build → preview → health loop. The
flow budgets and deciding evidence for F1–F8 live in
`.agents/skills/happier-performance/references/flow-budgets.md` under the
`journey-deploy.F1` through `journey-deploy.F8` rows.

## Activity selection (0.3 development)

The existing `readDeploymentActivityPage` accepts `actorAccountId`,
`kind: 'receipt' | 'operation'`, `requestedAtFromMs` (inclusive) and
`requestedAtToMs` (exclusive), alongside its existing placement and cursor
selectors. Receipt history applies requester and requested-time predicates in
the server storage query before pagination. Action operation history applies
requester and the corresponding created-time predicates at the daemon store
before pagination. The shared Activity owner merges those pages and keeps a
receipt as the canonical representation of its observed invocation ID. A retained
receipt reference alone does not identify the same invocation: repeated teardown
can have a different operation and requester. Operation-only demand reads one
receipt page for observed matches; an unobserved older receipt can leave its
operation visible, without a full receipt census or inferred identity. Pages
pass selections to this read rather than filtering the rows they already hold.
Filtered Action operation reads require the current V2 RPC and never downgrade
to a released V1 reader that cannot enforce the selection.

## Prepare with an Agent (0.3 development)

Project, Environment and creation-draft Prepare/Import entries use the returning
Session recipe composer. Its shared Session authoring controls select the Agent,
Connected Account and other launch choices for the workspace Machine. Cancelling
the recipe starts no Session and does not change Account defaults.

`deployments.prepare` takes either a canonical `sessionDraft` or an existing
`sessionRef`. A fresh recipe must retain the reviewed workspace Home, Machine and
directory; a changed placement returns `input_changed`. The ordinary Session
creation owner handles authentication and launch. Continuing a returned Session
uses its ordinary message Action. The preparation brief contains source intent,
without copying the launch recipe or Connected Account references into messages.
The signed child-purpose owner carries the admitted Prepare root through its
reviewed Session child: a fresh child can read the selected Machine codec, and
a continued child can read Account encryption currentness and its exact Session.
Host, Session and Workflow callers use that same owner. Ordinary Session birth,
access and input owners retain their decisions; no additional permission or
Account encryption-mode decision is made by Prepare.

Approved replay retains the original bound envelope and the receiving Machine's
host-private admission through the shared approval executor. The Session birth
issuer consumes those facts for its existing child proof; consent does not
reconstruct them from approval operands. If that proof cannot be issued, the
Action receipt retains `session.creation.authorization`, `permission_denied`
and `effectAttempted: false` before any Session launch.

Reviewed provider children also retain the admitted deployment root's finite
workspace census purpose. Home's native preparation owner selects workspace
references on that Home; the Project-row route keeps Account isolation. This
read spends the existing active deployment receipt, without provider-specific
permission rules or a new admission.

Cross-Environment saved service references retain the selected Environment in
the existing host-reviewed read child. Its signed `environmentId` must match the
child's Action input digest. The shared preparation scope opens only that
Environment's metadata, owned content and Machine codec reads while the root
deployment runs. Source and Artifact access remain with their resource owners;
the reference does not inherit the root receipt's content custody. The signing
Machine's custodian chose the operand, so when that custodian is not the
requester (a Team member's Machine, or a controller another person owns) the same
owner also requires the custodian's own Account to read the referenced
Environment; otherwise Home refuses with `verification_purpose`. A requester's
personal Environment is never readable from another person's Machine. Member
activation always runs as a forwarded `member` child (even on the controller's
own Machine), so the member carrier signs this one reviewed read too: the child
packet plus the `deployment.reference` proof, effect `deployments.environments.get`
only. Home admits that pair solely through the same reference-purpose owner; any
other reviewed child on a deployment child carrier stays refused
(`deployment_child_http`), and the carrier records `forwarded_child_purpose`
locally when it declines to sign. Matching
Protocol, daemon and Home builds are required for this unpublished 0.3 proof
projection; older strict development peers reject the added optional field.

The Prepare read composes reported Session work state, structured SCM Action
results and the Session's linked pull requests. Forge owns PR status and checks,
including closed and merged PRs; an open-PR-only checkout summary is insufficient.
Missing or unreadable facts stay unknown. A reported push or PR refusal retains
the SCM owner's outcome and recovery actions, without interpreting transcript
prose or promising that a branch or remote effect was preserved. Creating a PR
does not establish build or health validation, or make the source deployable.
The read adds no waiting operation or polling loop. UI composition consumes its
typed result; continuing after merge still requires ordinary Source review.

This unpublished 0.3 input cut requires matching UI, Protocol and daemon source;
older development readers reject the added draft. The 0.2 predecessor has no
Prepare Action contract. No persistence migration or compatibility adapter is
introduced.

## Advisory deployment preflight (0.3 development)

Configure uses `projectDeploymentConfigurePreflightV1` for name, port and hostname
syntax. The same projection is returned as `configurePreflight` by
`deployments.publish.prepare` when its optional `configure` draft is supplied.
Fields retain `valid`, `invalid` or `notProvided` and a normalized value; these
facts establish neither name uniqueness, free listeners nor DNS resolution.

`readDeploymentPreparationFacts` combines those facts with the existing
`projects.inspect` Action's `read: {kind: 'applications'}` projection when a
qualified workspace is selected. `detection.applications` contains each package
file's recognized framework, declared Node engine, build/start references and
unambiguous literal start port. Unknown declarations stay null; command bodies
are omitted. The read resolves no tools and requests no setup review. Configure
edits can use the pure projection without repeating inspection. These unpublished
0.3 additions require matching UI, Protocol and daemon source; no migration or
Prepare-to-PR progress inference is introduced.

The Promote data hook compares the selected source and destination Environment's
P42 variable-binding identities, including build/runtime phase. Its warning data
contains names, phases and secret flags, never values or secret references.
It shares two exact controller reads while demanded; read failures retain their
cause rather than becoming an empty missing-input list. Native admission and
secret acquisition remain authoritative. Surface composition is separate.

P30 `machines.services.list` accepts an optional `preflight` selection of published
port numbers and adapter-qualified native resource names. It returns only matching
retained managed-service rows with `coverage: 'managed_services'`. The existing
Resource follows matching entries and exits; no scanner, watch establishment,
native accounting sample or UI inventory read is introduced by this selection.
Port matches are advisory candidates: protocol, bind address, freshness and state
remain in the rows for review. Display labels and Compose service labels are not
native names; container target ports are not published ports. Empty matches do
not establish Machine-wide clearance, since unmanaged listeners and unobserved
native resources are outside this projection. Add preview projects declarations
from P60's final allocated source through the canonical syntax parser. Short-form
and interpolated ports remain declarations; only literal numeric long-form
publications feed the exact selector. Native effective ports and runtime names
remain unresolved until first start. The UI does not evaluate Compose syntax or
treat unresolved coordinates as clearance.

## Destination activity and scoped inventory (0.3 development)

Environment collection pages admit private Environment Artifact headers through
the Artifact access owner before selecting the visible page. Source-controlled
sharing and E2EE recipient-envelope availability use that same admission. The
reader continues through inaccessible candidate windows so they do not consume
visible slots or leave empty tail pages. Work follows examined candidates in
the existing page-sized batches. The optional `includeTotal: true` demand also
scans the full query selection through that same header admission and returns
`totalCount`, excluding cursor and page size. Ordinary reads avoid this census.
The total is omitted when projection is incomplete, and is carried by the
collection controller and `useDeploymentCollection` with the same Account and
query identity as its rows; consumers do not count loaded pages.

The Account inventory requests its page and the Artifact bodies it displays in
one Home read. The Artifact owner opens bodies against the same snapshot's
admitted Environment headers and applies ordinary access to the named
Receipts and live-address Domains. Link-only rows receive no Environment body.
E2EE bodies stay encrypted until the Account's existing client opener. The
metadata Action keeps its header-only contract. The opted-in HTTP request
requires matching 0.3 development UI and Home source.
Malformed readable records retain the collection's partial-coverage behavior.

The Account deployment activity projection counts readable, non-deleted Environments
whose latest attempt is running or failed. It uses the existing Source admission and
receipt-state projection, one aggregate read and the existing Account invalidation
push. It never counts a partial inventory page. Equal activity publishes no change;
hidden badge demand performs no reads. The destination catalog names this signal
`deploymentAttentionCount`; `useDeploymentDestinationSignal` exposes its count,
read status and recovery from the shared Account controller. A missing count is
unknown, including a peer that returns only the earlier boolean projection.

The UI History transport opens the visible receipt page through the Account's
mode-aware Artifact reader in a batch. `projectDeploymentReceiptHistoryEntryV1`
exposes controller and Machine member `steps`, preserving their labels, states
and recorded timing; member steps carry `machineId`. This is a client read
projection, with no added receipt storage or per-row operation read. After a
failed native activation, the Machine receipt records the failed step.
First-deploy candidate cleanup has its own step and log range. The Overview
opens the failed step's retained service output.

Development receipt content records private `actor` references at the admitted
root's first execution transition from `operationAcceptance.actor`. The Action
operation owner captures the admitted cause and updates it with the actual
approval before dispatch; receipt writers do not classify child contexts. The
common Action attribution owner selects
the authenticated approver, the present person's admitted trigger, the Session
Agent, or the Workflow Run. Agent and Workflow `onBehalfOf` people retain both
Home and Account IDs. Observation and recovery preserve captured attribution;
older content without it remains unknown rather than classifying its
`requestedByAccountId` as a person. History, Activity and the collection's latest
deployment consume the same receipt-facts projection. Actor names remain with
the existing people, Session Agent catalog and accepted Workflow metadata owners;
`useDeploymentActorPresentations` composes those demanded names, including the
Account owner's unknown-person fallback. Names are never copied into receipt
metadata or public server columns.

`useDeploymentBackupFacts` optionally reads native backup inventory for requested
source IDs and exposes `restorePoints` as a ready count or unavailable. Receipt
history never establishes how many snapshots remain after pruning or deletion.
The existing explicit reload refreshes the count; hidden demand adds no reads,
and a changed Account lifetime cannot retain the previous Account's facts.

Account-wide Domains and data-service pages use `deployments.domains.page` and
`deployments.data.page`. Each demanded page includes its Environment headers and
caller-authorized Artifact content in one response. The PostgreSQL reader captures
Source, Team credential and Artifact facts in one statement, then applies the same
access evaluators as per-Environment reads. Account-owned, shared and Team content
remain visible according to those evaluators; a page introduces no new audience.
Opaque continuations advance beyond denied candidates without exposing their ids.
Unavailable private content gives partial coverage. Data services derive from the
existing Environment content; they have no separate Database record. These page
leases retain the controller's demand, invalidation and explicit continuation;
they do not acquire per-Environment health observers. Surface composition remains
separate from these nonvisual readers.

The selected database detail requests `acquireDataServicePage({ environmentId })`
through the same controller. This local read uses the existing Environment metadata
and Account Artifact readers, then the same database size and subject projection.
It does not depend on the current Account page or advance its cursor; Account-wide
callers continue to use the paged query without `environmentId`.

The Account Domains page carries the same admitted `projectSources:[{id,name}]`
projection as the Environments inventory. Its opened items expose
`environmentTitle` and `projectSourceName` through the shared Environment
presentation reader: private titles come from the bundled mode-aware Environment
Artifact, while Source names retain their existing disclosed-metadata contract.
Legacy responses without Source presentation yield a null name. No row requires
another Environment, Artifact or Source request.

`useManagedInventory` accepts optional `kinds`: omission retains the complete
inventory, an empty list acquires no families, and requested families retain their
native coverage and continuation. Configured backups borrow the App page without
exposing unrequested App rows. Store Installed retains the complete inventory,
including configured checks, backups and setups.

Configured checks expose `lastResults` from the saved health observer's existing
encrypted Account KV checkpoint. Each result retains its check id, status and
actual probe time. Equal later observations do not republish solely for clock or
latency changes. The demanded reader acquires one `health:` page, follows Account
KV pushes, and exposes explicit continuation. Loading, never observed, not loaded
on the current page and unavailable remain distinct from a failed check. Matching
uses the Automation id, trigger id, trigger revision and source selector, so an
edited check cannot inherit an earlier configuration's result. No new probe,
schedule or health evaluator runs for this view.

Check now invokes the saved kind's public Action on its configured observer.
Built-in checks resolve that Action from their declaration. The open Check
detail shows the returned observation until the observer supplies a newer
one. The observer's checkpoint owns retained history and uptime.

## Home target admission (0.3 development)

Deployment Actions normalize the selected local profile to its admitted portable
Home identity before preparation, destructive review, input digests and signing.
The local profile remains available in invocation context for route and credential
lookup. Backup/restore hosts and storage consume the canonical target; Machine
and installation binding remain separate. Admitted repository workspace matching
uses the same profile/Home relationship for both target and stored references,
and refuses foreign or ambiguous workspace identities before effects.

## Domain DNS readiness (0.3 development)

An own-server Environment can offer a temporary Cloudflare Quick Tunnel or
Tailscale Serve Domain for a selected service, container port and workload
Machine. Draft Verify inspects the selected provider and workload without
starting a connector. Add requires review of the audience and starts the provider
only from the admitted installation's retained service on a local Docker engine:
through its published TCP port, or on a native Linux engine through its container
address when it publishes none. The installed workload owns
the connector. The Environment controller settles its result through the
ordinary Domain registry and stores the assigned hostname and audience in the
protected Domain content. Home stores the controller and workload identities
for routing.

Quick Tunnel is public and for testing. Serve is limited to the tailnet and
reports an occupied root slot through the Serve owner. Attached Verify reports a stopped provider, and Remove stops the connector before
settling the Domain.

A Quick Tunnel ends with its connector or service; a replacement uses a new Domain
and receives a new hostname. A Serve address is kept until it is removed.
`ownServerTemporaryDomainRoutes.ts` on the workload Machine follows the service's
own observations and serves the address again, at the same name and port, when the
service runs again. After a daemon restart the Environment service recovery hands it
the Home's saved Domains; one whose content the installed Account can't open stays
stopped. It never moves to another port: Verify records `address_taken` when the port
is in use. Verify also retries a kept address, for example after Tailscale itself was
restarted. Home learns the result only from Verify.

Each connector carries the process owner tag `service.address/<Domain id>`. A daemon
that was killed leaves its connector running; the next one ends the process with that
tag before it serves the address again, for a Quick Tunnel too. Remove ends it as well
and fails with `connector_still_running`, keeping the Domain, when it can't.

The existing `deployments.domains.verify` Action supports finite draft inspection
with `mode: 'preview'`, as well as signed verification of an attached Domain.
Draft inspection selects the admitted own-server ingress without creating a
Domain or Artifact or preparing infrastructure. Unsupported provider, tunnel or
private-only ingress returns an unavailable result rather than a native proof.

P41 resolves the hostname and uses the existing native Caddy writer to insert an
exact temporary host/path route serving a random token on its public HTTP
listener. A single request through the hostname must return that token without
following redirects. The writer removes the exact challenge after success,
failure or cancellation. No record, a resolved name that did not return the
challenge, and a matching challenge are distinct outcomes; resolver, transport,
admin and cleanup failures retain their unavailable causes. Tokens and response
bodies are excluded from published evidence. A same-Machine observation proves
this route from its vantage; it does not establish outside-network reachability,
application health, certificate validity or a public-IP record value.

Attached public-listener Add and Verify observations use this finite proof before
the existing signed P40 semantic settlement. Private-origin observations omit the
inapplicable public proof. Both surfaces consume the same typed DNS projection.
The nonvisual Action adapter
performs work only on explicit demand; the surface owner wires open and manual
Check again. There is no polling, background registry or public-address discovery.

The separate `deployments.domains.dns.create` and
`deployments.domains.dns.verify` Actions consume required records already retained
in a provider Domain's `providerObservation.dns`. The person selects the DNS
Action, Connected Account, hosted zone and TTL for that operation. The Domain
owner groups records by name and type and dispatches them through ordinary
reviewed children; it neither derives addresses nor keeps a DNS registry.
Native Domains return `required_fact_unavailable` for `domain_dns_records` from
`expected_ingress`: the token challenge above does not produce record values.

The Cloudflare plugin exposes `records-create` and `records-verify` through that
same reviewed DNS role. Its zone picker supplies the Action identity alongside
the connected Account's zones. Creation adds missing DNS-only records and leaves
incumbent records intact; verification reads configuration without writing. A
lost write acknowledgement returns an unknown outcome, so inspect configuration
before retrying. Public DNS propagation and provider activation still use the
Domain's existing Check again operation. DNS hosts without such a plugin retain copy-records and
verification without an automatic write path.

The Route 53 plugin (`packages/plugins/dns-route53`) fills the same role for domains
hosted at AWS, from the same **Add DNS records** form: the person picks the DNS
provider, then its account, zone and TTL. Its `zones-read`, `records-create` and
`records-verify` Actions are Account Actions, so they run in the App or CLI and need
no Machine. The connection keeps an IAM access key ID and secret access key; saving
and testing it lists one hosted zone. Temporary (`ASIA…`) keys are refused because
they expire within hours. The keys reach an Action through environment
materialization and sign the request with SigV4; the secret itself is never sent.

Route 53 keeps one record set per name and type. Creation reads that set first and
sends AWS `CREATE` when it is missing. A TXT value joins the texts already there in
one atomic `DELETE` and `CREATE` of that exact set, which AWS refuses if the set
changed meanwhile. Any other different set, alias or routing-policy record is refused
and left as it is. Zone reads leave out private zones. Verification checks that the
set contains the required values and doesn't compare its TTL. Creation returns
`pending` with AWS's change ID; passing that ID to `records-verify` reports `pending`
until AWS has applied the change to its own name servers. Neither result means public
propagation, Domain readiness or application health. AWS error codes become a typed
cause with a remedy; AWS's own message is never carried, because a signature refusal
repeats the signed request. A lost write acknowledgement returns an unknown outcome;
check the records before retrying.

A Domain's records are written one after another, for every DNS plugin, because
Route 53 refuses a change while it still handles another one for the same zone
(`PriorRequestNotComplete`). Someone else's change can cause that refusal too, so the
plugin sends the refused change again the way AWS SDKs do: three attempts in all,
waiting up to one and then two seconds. A refused record doesn't stop the ones after
it; cancelling does. The Action then returns the first refusal, with every tried record
and its outcome in `details.records`, and the App lists which records were added,
refused or not confirmed. Checks of several records run together. When
an account holds two zones of the same name, the picker shows their IDs and
preselects neither. See the
[AWS change API](https://docs.aws.amazon.com/Route53/latest/APIReference/API_ChangeResourceRecordSets.html)
and [record-list API](https://docs.aws.amazon.com/Route53/latest/APIReference/API_ListResourceRecordSets.html).

## Platform variable roles (0.3 development)

Vercel and Cloudflare platform targets project variable names, presence and
ownership through the deployment binding Actions without returning provider
values. Synchronization preserves unowned keys and other provider environments;
provider metadata without a revision cannot establish external drift.
Secret-reference writes acquire the exact Saved Secret revision through
invocation-bound `services.secrets.readSavedSecret` and construct an ordinary
HTTP body. Host custody registers redaction before returning material; the HTTP
owner blocks cross-origin secret-body replay and the invocation owner sanitizes
results and logs. Missing authorized key-holding E2EE custody returns
`secret_use_client_required` before the affected provider write. Plain-value
writes and owned-key removal use the same provider adapter roles.

## Platform runtime logs (0.3 development)

The canonical `deployments.logs.read` Action uses the retained provider deployment
and admitted controller. Platform callers supply `serverId`, `environmentId`,
`deploymentId` and `kind`; the receipt supplies the target and controller routing.
Machine log callers retain their target link, Machine and installation coordinates.
Platform logs need no fabricated Machine coordinates or Compose service.
Vercel returns `follow_only` immediately for a finite runtime read. The existing
`readResource` path consumes that result and the Runtime companion offers Follow.

Follow uses the declared Action's existing read observer and the existing native
log watch. The generic Resource subscription `pages` event carries finite content
to that watch's own subscriber. It never re-executes the initial read to recover
already-emitted frames. Rereadable Resources continue to invalidate normally;
no watch-slot selector, history cursor or background log store is added.
The Environment Runtime companion uses the same native/Forge log viewer as
Machine service and deployment-step logs, including Find, copy and save. Hiding
the pane or pausing Follow releases its existing watch demand; Retry reopens it.
Partial rows remain visible after recoverable failure, with an incomplete notice.

Own-server Compose Runtime and adopted Compose services use the Machine service
viewer. Follow subscribes to Docker output for the admitted container generation
and invalidates the existing bounded log read when Docker emits a new chunk.
Closing the view, retiring the admitted generation, or ending a container's log
stream closes the Follow subscription. Environment watches also close when their
existing access observation reports withdrawal.

Vercel's documented runtime endpoint is a live `application/stream+json` response.
It provides no historical paging or resumable cursor. The adapter's line framing
uses the official CLI endpoint consumer as characterized in its recorded fixture;
build events remain a separate request. Normalized row fields are retained in
the native page's text, and optional row identity supports display-only duplicate
suppression in the existing native projection. Reopening Follow starts a live
stream. A gap between streams is possible, and already displayed rows stay visible.
Provider tenants, permissions, stream framing and retention remain release checks.

## Platform upload evidence (0.3 development)

Vercel promotes a Preview deployment by rebuilding that exact deployment for
Production through `POST /v13/deployments`. The receipt observes the new native
deployment ID and settles when Vercel confirms production traffic. For a selected
Production deployment, the adapter uses the existing `POST /v10/projects/{projectId}/promote/{deploymentId}`
alias operation. A `READY` build with a pending alias remains in progress. Once
Vercel's project names the rebuild as its current Production target, the exact
deployment response can confirm alias assignment while the project's alias fields lag.
[Vercel promotion guide](https://vercel.com/docs/deployments/promoting-a-deployment)

Cloudflare **Create new** enables the Worker's public `workers.dev` route when it
creates the script and leaves preview URLs disabled. **Use existing** observes and
preserves the existing route configuration. After Cloudflare confirms the version
is serving, Happier reads the selected Worker's route with one exact Worker GET.
An enabled `workers.dev` route gets one credential-free public GET. A successful
response or redirect confirms
the address for the receipt. A disabled route records an empty list. An unsuccessful
address check leaves the address unknown and keeps the confirmed deployment result.
A serving platform receipt with no provider URL leads to the Environment's Domains
page. Platform receipts use platform outcome copy and omit Machine execution and
Docker image-retention facts.

Platform deployment targets expose their declared Git integration and Upload methods through the shared target chooser. The selected method goes to inspection and the existing `deployments.deploy` intent; choosing Upload does not grant provider Git access or permit arbitrary local-folder publishing. Both methods retain the repository Source and reviewed immutable commit. Vercel uploads source for a remote provider build. Cloudflare Workers and Pages prepare output on the controller through their shared pinned container/toolchain owner, without attaching the platform's variable bindings to local Exec.

In 0.3 development, Pages Direct Upload Create records the relative output folder in the prepared link. Project inspection can suggest a single folder containing an `index.html`. Setup asks for a folder when there is no suggestion. The build uses the selected folder, or the Wrangler `pages_build_output_dir` for a link without one. A first Worker Upload can resume setup after a name conflict when the exact Worker has no versions. The resulting link treats that Worker as adopted.

The wizard opens the available deployment log inside the serving card. A controller-built upload offers its captured log. Deployments built on a platform can use its declared build log reader.

Provider Create, Inspect and Link Actions return the authored `sourceMethod` in the TargetLink's existing protected provider content; UI, CLI and agent callers consume that returned choice. Reopening the Environment reads that selected runtime link with the Environment's Artifact batch. UI and daemon use one resolution rule: an explicit invocation method overrides the recorded link method; links without the optional field retain the legacy Git default. Compact retries retain their already admitted method. Previously created links whose choice was lost are not inferred or backfilled: choose Upload explicitly or link the target again.

Vercel Create supports Upload and Git integration on github.com, gitlab.com and
bitbucket.org. GitLab repository paths retain subgroups (`group/subgroup/repo`);
Bitbucket uses `workspace/repo`. Create and Inspect share one native link reader
and retain each forge's deployment IDs. Git creation uses the reviewed repository
through Vercel's existing forge connection; a provider refusal retains its typed
reason and grant link (GitHub App installation, or Vercel Account Authentication
for GitLab and Bitbucket). Self-managed forge hosts remain upload-only. An explicitly requested
production branch is applied within the same Create Action. If that branch
update fails or its acknowledgement is uncertain, the created project identity is
retained and the result shows the branch outcome and provider cause. The person
can recover without creating the project again. This is unreleased 0.3 behavior.
Create checks the reviewed runtime Link before creating a provider project.
When the Environment already has a runtime Link, the request must select that
exact Link and revision for replacement. Home compares the selection again
atomically when it writes the association. If association fails after provider
Create, the Action, approval and retained operation keep the typed refusal.
The retained operation also holds the exact project. **Finish linking** uses
that project and the current Environment revision.

In 0.3 development, linking an existing Environment through a Vercel connection
keeps the selected Preview scope before the project's first deployment. Vercel
requires a specific Git branch to manage Preview Domains. On the first Publish
review, Happier shows Production when Vercel will make that deployment
Production. A later Preview deploy from a saved link stops before sending
source if the project has no prior Production deployment. The person can
review and approve a separate Production deploy.
[Vercel environments](https://vercel.com/docs/deployments/environments) ·
[Vercel branch Domains](https://vercel.com/docs/domains/working-with-domains/assign-domain-to-a-git-branch)

In the unreleased 0.3 private Vercel pilot on a Broker Home, a Machine-free Environment uses
the Account's Broker enrollment for Check, Link and Deploy. Open **Check Vercel
project** in the Happier app on a phone or tablet. A signed Check supplies the
provider facts for the existing Link review or for creating the Environment.
The Account signs for the production or preview destination shown in the review.
If Vercel reports a different effective destination when the Broker re-inspects
it, Deploy asks the person to review the latest changes.

In unreleased 0.3, you can create a Railway service from a selected GitHub
repository and branch or link an existing service. Railway builds the latest
commit on the connected branch at creation and redeploys when commits are
pushed. For an explicit Deploy, Check confirms the service repository and
Railway's access to it. The reviewed checkout must be clean and the commit must
be on the published branch. Deploy submits that exact SHA. If Happier asks you
to choose a default connected account, run **Choose default connected account**
(`connectedServices.purposes.default.set`) for
`happier.scm.github/overview-target-read`, purpose `github-connected-account`.
Select your GitHub connection and repeat Check. This is the requesting
Account's source read. Railway's own GitHub app also needs repository access.
[Railway Manage Services](https://docs.railway.com/integrations/api/manage-services) · [Railway
GitHub autodeploys](https://docs.railway.com/deployments/github-autodeploys)

The Railway project picker offers **Create Railway project**. Choose a workspace,
name the project, and approve creation. The project and its default environment
are selected from Railway's response. The environment picker can also create
an environment in the selected project. Agents use the same approval-required
plugin Actions, `happier.deploy.railway/actions/project-create` and
`happier.deploy.railway/actions/environment-create`. Railway billing may apply.

To delete a Railway scope, agents and CLI callers first invoke
`happier.deploy.railway/actions/project-delete-preview` or
`happier.deploy.railway/actions/environment-delete-preview`. Pass the returned
scope and lists unchanged to the corresponding `project-delete` or
`environment-delete` Action with the same Railway account and IDs. Review names
the Railway resources. It returns `happierLinks: "not-checked"`, and the approval
says Happier could not check which Environments and Links use the scope: a
Link's Railway coordinates live only in its content, which an Account Action
cannot open. Any Environment or Link that uses the scope stops working, and
Happier retains those records. Railway databases appear in the
service inventory, with Railway's known database templates also identified
separately.

If the Railway inventory grows or a reviewed name changes, the Action refuses
before deletion. Preview and review again. Railway executes the cascade once by
scope ID, so a resource created concurrently after the inventory read can be
included. If Railway does not acknowledge deletion, Happier checks whether the
scope is gone once. A scope whose absence could not be confirmed is returned as
`kept-unchecked`.

The protected Link and receipt carry provider coordinates as
`providerEnvironment: { kind: 'native', selection }`. Each deployment target
declares its closed `nativeSelectorSchema`. Protocol composes that schema into
the target's role inputs and checks those declarations at manifest admission.
The Link and receipts keep a separate `providerIdentity` tuple for comparison.
The runtime descriptor may declare a closed `createNativeSelectorSchema` for
Create inputs that name a resource to be provisioned. The Create result and
the other role inputs use the regular coordinate schema.

An Account Action can request `linkCoordinatesForPlugin` on
`deployments.environments.get`. The Action host opens the Link revisions from
the admitted Environment read and returns `targetLinkCoordinates` with each
live Link ID and its `providerIdentity` for that Plugin. A selected Link with
unavailable coordinates returns a read failure. The response keeps Link bodies,
native selectors, and credential principals private.

If a Railway-assigned address remains pending without a hostname, the existing
Domain Verify action accepts the exact hostname the person found on the linked
service. Railway checks the project's service and environment for that
provider-assigned address before the shared Domain owner records it. A check
reads the address inventory and never creates another address.
[Railway Manage Domains](https://docs.railway.com/integrations/api/manage-domains)

The existing `DeploymentTargetRoleResultV1` carries optional `uploadProvenance`: the exact source manifest and a provider build location, or the controller container image, toolchain name/version and prepared-output manifest fingerprint. This evidence lives in the existing receipt's platform observation, displayed by the receipt and its Build logs through one shared presenter. The canonical observation writer preserves the original evidence when subsequent status reads return lifecycle state alone; it creates no upload store or additional receipt. Provider preparation's existing `reviewNotice` discloses the upload build location and Cloudflare pins before execution.

This document records the server implementation behind deployment. Operator recipes and configuration are owned by the published [self-hosting guide](../apps/docs/content/docs/self-hosting/index.mdx), including [Docker and Kubernetes](../apps/docs/content/docs/self-hosting/docker.mdx#kubernetes).

In 0.3 development, the GitHub PR Preview read carries the Environment owner's
optional controller availability separately from receipt readiness. A paused or
unknown controller does not remove a serving app's URL or change a teardown's
receipt state. Both the PR surface and agent read consume this same projection,
including a created child without a first receipt. Recovery opens the existing
Environment settings. Machine presence changes invalidate the existing deployment
Resource; reconnect does not start a Deploy or publish a PR status.

In 0.3 development, `projectDeploymentDomainFactsV1` owns the recovery projection
for the Domain's recorded controller operation. A typed `not_found` from that
exact operation read projects an unknown outcome, exposes the reason in Technical
details, and permits a fresh Remove. Pending or unavailable reads keep removal
unresolved. This projection preserves the persisted removal intent and captured
placements; only verified native absence can tombstone the Domain.

Domain removal in 0.3 development uses the SDK's shared
`settleDeploymentTargetDomainRemovalV1` owner. After the removal attempt, the
provider adapter observes the selected Domain once: a native 404 or absence from
its Domain list settles removal, including when the DELETE response was lost or
failed. A DELETE acknowledgement alone cannot settle removal while the Domain is
still present; that outcome remains unknown. This observation does not retry the
mutation or poll the provider.

In 0.3 development, Cloudflare Domain preparation and retirement accept the API's optional pagination metadata and omitted or null tunnel configuration. Without pagination metadata, the route owner reads through an empty page before deciding ownership or absence. Malformed responses retain `providerOutput` in the existing Domain failure details: an endpoint template, issue path and expected type, without response values or credentials. The original provider cause, required fact and remedy remain attached, including when remote changes leave the outcome unknown. Preparation creates each target's sealed connector grant automatically; a failed grant write retains its typed cause and HTTP status without credentials or response values.

Cloudflare preparation records observed creation for the exact Cloudflare account and tunnel ID in the private Environment Artifact. Home commits it with the Domain preparation, so it survives removal of the Domain that created the tunnel. Removal first retires native routes and the final connector, then removes owned provider routes and DNS. Home captures whether this removes the last Tunnel-placed Domain in the Environment. Direct and edge Caddy Domains do not keep the shared tunnel alive. The Cloudflare Action removes the tunnel only with creation provenance and no foreign ingress. Adopted and shared tunnels, tunnels with foreign ingress, and older tunnels without creation provenance remain, with a typed reason in the Domain mutation result. Older Domain-local creation proof remains valid for the Domain that holds it. A failed native removal leaves the provider unchanged. Tunnel deletion settles from observed absence, including an initial exact-ID 404 or absence from the paginated active-tunnel list after a lost or failed DELETE; an acknowledgement while the tunnel remains present is an unknown outcome. There is no automatic retry or polling. These are unreleased 0.3 source contracts.

In 0.3 development, the Cloudflare plugin's read-only `cloudflare-named/selections-read` Action lists complete named tunnel selections for a connected Account and selected zone. It derives the Cloudflare Account ID from that connection and supplies its canonical connector image and version pin; callers can explicitly override those defaults. It reuses selected-zone validation without requiring Zone Read, and reports `connector_discovery_unavailable` rather than claiming the connector is running. Native execution verifies that connector; the route owner separately decides hostname-route and DNS ownership.

In 0.3 development, choosing the Cloudflare Workers or Pages target fixes the product for its linking choices. Each target supplies its own Inspect fields and choice Resource. The sheet selects a Cloudflare Account and a Worker script or Pages project. For an existing Pages target, the sheet asks for the provider environment after the Pages project is selected. The Workers picker carries the immutable tag from the script list. Inspect verifies the selected tag and name with an exact Worker read. A selection without a tag still resolves it by name. Inspect returns the complete Worker or Pages provider identity. Reinspection still accepts a complete identity, and Pages checks that it names the project read.

In 0.3 development, the Environment draft uses that same platform editor for Vercel, Cloudflare and other declared runtime targets before Save. Check reads the provider without requiring an Environment to exist. The UI and agents use the read-only Target Check Action to report whether another saved Environment is already linked to the same provider scope. Check uses the selected Source and reads matching target-link Artifacts under the requesting Account. A delegated Check uses the same target-link inventory admission as Create, scoped to the signed Source owner and selected contribution. Check carries only read authority. After the creation review, Create saves the Environment and passes the exact inspected provider content to the existing target-link Action. A refused link preserves the created Environment and opens its Settings for recovery. The draft and saved Permissions page share the existing deployer controls: managers, members, or chosen people and Groups from the Source's owner and shared audience. Shared Teams use the existing member and Group picker; a directly shared Account or Group can be chosen without expanding its access. Production protection remains a separate choice; Source audience admission still owns which principals can be selected. The saved Environment keeps the intended plugin contribution in its protected content, so an unlinked row can name the platform and Setup can match the same place on a later run.

If Link could not associate a resource the platform acknowledged creating, the wizard carries the typed recovery back to the same Environment. **Use `<name>`** finishes that association.

In unreleased 0.3 source, Cloudflare Pages Direct Upload sends missing assets in
size-bounded batches before registering hashes and creating the deployment. It accepts the provider's `success: true` asset-upload
and hash-registration acknowledgements without a `result` field. Data-bearing
responses still require `result`. An explicit provider rejection remains
`provider_request_failed`; a lost or malformed mutation response remains
`outcome_unknown`. Provider response text and authorization material are excluded
from failure diagnostics. This decoder behavior follows the
[Pages Assets API](https://developers.cloudflare.com/api/resources/pages/subresources/assets/).

The deployment target SDK settles an oversized provider response using the
operation's declared read or write intent. Cloudflare Pages `check-missing`
uses POST and reports a read failure if its response exceeds the host limit.
A write with an oversized reply retains `outcome_unknown` and the sanitized
cause. Vercel also records an unknown outcome when a dispatched write receives
an HTTP 5xx, preserving the native error code and status when available. An
exact read can settle a deployment once its provider ID is known. Recovery
uses the existing receipt observation without replaying the write.

In unreleased 0.3, Railway can return a GraphQL error with HTTP 200. A single
documented permission denial or missing reviewed commit without response data
records `provider_request_failed` and preserves the typed Railway cause in
the receipt. An ambiguous response still records `outcome_unknown`. The
transport excludes provider error text from the receipt.

A positive Railway Cancel acknowledgement for the retained deployment ID
settles its receipt as `cancelled` even if Railway no longer lists the attempt.
[Railway deployment API](https://docs.railway.com/integrations/api/manage-deployments#cancel-a-deployment)

In 0.3 development, public terminal deployment settlements and failed, cancelled
or unknown receipt-list rows use the shared failure-recovery projector. List
recovery names the unavailable deployment result and a state-specific remedy
from existing metadata; it does not open private receipt content or claim a
provider prerequisite. Detailed private failures remain the existing receipt
reader's responsibility.

In 0.3 development, Stop and remove prepares a typed `nothingDeployed` result when
complete Environment-wide receipt History is empty and no target has an active
deployment or imported native workload. It skips source content, receipt creation
and native preparation, then uses the same teardown Action and HTTP route to
invoke the existing Environment deletion owner. That owner retains its authority,
revision and complete-workload disposition checks. Partial or unavailable History
and deployments on another target cannot establish this absence. A missing Docker
executable alone does not prove absence on a previously used target. Unavailable
observation or interrupted removal keeps the outcome unknown, with a sanitized
cause code in the step proof and Action details; command output is not included.
Retrying an unknown teardown step looks first: proved absence continues, what is
still there is removed, and an unreadable state writes nothing. A confirmed
Docker network-removal refusal settles failed, so explicit retry can resume the
same receipt from its first unproved step while skipping completed steps.
Native teardown runs on the recorded Environment controller, which dispatches
native observation and removal to the sole target Machine through the existing
admitted-child transport. Prepared references stay pinned through review. Only
explicit `detachKeepRunning` uses Account storage. Native admission explains unsupported target shapes with a sanitized
cause, a reason and a remedy.

In 0.3 development, a lost native Action HTTP response follows the existing
controller Action operation for Add, Deploy, teardown and restore. The host and UI
consume the shared Protocol request-identity owner: creation intent, Environment
intent or prepared restore identity takes precedence over the transport request
id. Actions without a derived identity retain their original transport request id;
template previews create no operation. The terminal operation result decides
success or failure, including acknowledged partial Add progress. A fully reconciled
terminal record can end observation while an earlier terminal-read reply is lost,
including failed or cancelled records with no result. The in-memory qualified
record carries full-read provenance; a list summary still requires the complete
record, even at the same revision. Environment absence
alone does not prove cleanup completed. Failed observation retains the unknown
outcome. Recovery neither repeats the effect nor adds a polling timer. A removal
refused because a deploy is running offers History and the receipt's existing Stop
Action, using the receipt owner's cancellability and cancellation-consequence facts.

In 0.3 development, Stop and remove reviews native named volumes through the same
`deployments.teardown` Action with `mode: 'preview'`. The controller observes
Compose-labelled volume membership on the recorded target Machine, including a
remote target through its existing read-only preparation child. The same
inventory lists unnamed image data: anonymous volumes (Docker label
`com.docker.volume.anonymous`) that the target's containers mount, such as a
Postgres data directory with no named volume, including data a container
inherited across an in-place redeploy. These rows carry `anonymous: true` and the
review labels them "Unnamed volume … (from image)"; the person confirms one by
its 12-character id. Preview cannot dispatch removal. Each volume defaults to Keep; Delete carries its exact name and
matching confirmation in the Action input. Native admission binds those choices
to the owned volume inventory once, and the existing receipt executor removes only
the selected names. Omitted choices preserve every volume. Container removal
never deletes data itself: teardown, generation retirement, release retention and
failed-candidate cleanup remove containers without `--volumes`, so unselected
unnamed image data stays on the Machine like an unselected named volume. Complete History for a
never-deployed target proves there is no data to keep; optional native inventory
does not block its removal. Retry consumes the
retained receipt inventory, including volumes already removed by that operation.
Older strict-schema daemons reject the new preview or explicit volume operands;
clients retain the review on that failure and never retry as an implicit deletion.

In 0.3 development, removing an Environment preserves its resource custody. Its
current Source manager can later use the same teardown Action with the exact
retained target link and selected volume names, including after Source removal.
This does not admit Deploy or Restart on the removed Environment.

A native deploy can restrict its operation to an explicit `services` set without
changing the exact source definition. Preparation discovers images for that set;
review rejects dependencies outside it, and migrations and service publications
for excluded services do not run. Choosing a set requires the existing definition
Manage role. A later deploy without that operand uses the source's ordinary selectors.

Preview PostgreSQL provision retains cleanup choices only when that set matches
the child's generated PostgreSQL inventory. Canonical template volume metadata
identifies the data targets; effective native storage review refuses a repository
merge that replaces those targets with host binds, external volumes, foreign
drivers or driver-backed host paths, or names outside the child's Compose project.
Other repository mounts keep their ordinary
semantics. The native owner intersects actual activated container mounts with
those reviewed named mount targets and Compose-labelled owned volumes. It records the exact Machine and volume names in
the receipt and successful deploy result as `previewCleanup`. Application,
external, anonymous and unrelated volumes supply no deletion choice. The existing
teardown Action consumes the retained explicit choices after copying and app
deployment; ordinary restricted deploys supply no automatic cleanup authority.

In 0.3 development, the app, credentialed CLI, Session Agent, MCP, and Workflow
dispatchers use the shared Environment placement resolver. An unplaced Action
that needs an Environment's controller uses the controller returned by one
Environment read with the requester's credential. The CLI preserves an explicit
execution Machine for Home admission. An Action that already carries its
controller can be placed without an Environment read. Restart addresses the
captured service Machine directly. A Target Link runs on its Environment
controller and retains the linked resource's Machine in the Action input.

Teardown mint and Domain Remove child admission keep the Environment's recorded
controller Machine authoritative. A request on another Machine returns
`credential_scope_denied` with reason `controller_placement_mismatch`, the
recorded `controllerMachineId` as its required fact, and a remedy to run on that
Machine or make it reachable. The existing Action failure fields carry this
refusal through HTTP; admission never substitutes a controller.

In 0.3 development, Environment and Domain writes use the deployment isolation
owner: Read Committed on PostgreSQL and Serializable on other providers. The
Environment row lock and revision CAS exclude competing writes while allowing
unrelated Account cursor publication; creation uses its existing intent lock.
Delete, unlink, explicit detach and signed receipt transitions retain their
Read Committed transactions. A confirmed Home rollback reports the missing
transaction commit, a retry remedy, and a sanitized database cause before native
dispatch, without increasing retries.

In 0.3 development, the host request-key owner permits a new reviewed deployment
attempt after a settled failure explicitly records `effectAttempted: false`.
Fresh preparation may replace the candidate Artifact address; every other prepared
operand and the requester origin must match. Successful, active and uncertain
effects retain the existing replay/conflict behavior. This policy is host-local;
it changes no persisted request identity or wire format.

The global HTTP timeout response carries `transactionOutcome: rolled_back` only
when the transaction owner established rollback with no earlier ambiguous attempt.
The shared Home response reader preserves the timeout code and that certainty, so
Store retains the recovery fact and remedy in its partial install result, keeps
the created Environment, and offers another deployment review.
A timeout without this fact stays uncertain. An accepted receipt continues through
the existing dispatch and settlement owner. This is an unreleased 0.3 response
extension (including optional partial-result recovery fields): reload the matching
clients and hosts together. Older readers conservatively keep timeout outcomes
unknown; no stored format or native execution contract changes.

A returned template partial settles its root invocation and retains the failed
step's recovery, including an uncertain child deploy. The UI deployment API follows
a missing root outcome through its retained operation. Store uses that shared
recovery and keeps the open install result across modal remounts and pane resize.

Repository template Apply runs its prepared write and temporary checkout cleanup
in the existing Action operation. Environment bindings and template metadata
advance after the repository steps succeed.

## Redeploy after teardown (0.3 development)

Native removal releases unused Compose project networks after removing the
witnessed containers. Service retirement, generation replacement, failed-deploy
cleanup and full Environment teardown share this network owner. It includes
stopped containers when checking network holders and preserves shared Caddy
attachments while another workload still needs them. It also retains Caddy's
primary network: Docker keeps that dependency in immutable `HostConfig.NetworkMode`,
so detaching and removing it would prevent Caddy from restarting. Service Stop deliberately
keeps its containers and networks available for Start or Restart; Detach with
keep-running also preserves the workload.

The shared member-version projection treats successful teardown as proof of
absence for its captured installations and ends their older activation/restoration
history. A fresh deploy has no incumbent to restore. Failed or uncertain teardown
does not prove absence; a later successful deployment supplies its own version.

In development, `deployments.templates.instantiate` requires `target.installationId`
from the selected row of the existing `machines.list` Action. This nullable public
identity is also visible to Machine Use recipients; it grants no authority. A
missing identity cannot select an installed target. Template creation still
requires Machine Manage and the existing Project and Environment permissions.

In 0.3 development, adding a catalog service or database to an existing Environment
uses `intent: "add"` and `destination: { kind: "stored" }`. The template preparer
opens the saved definition at the supplied Environment revision and preserves its
existing services. Callers may still supply an exact definition pin; they do not
need to read an internal Artifact or compute a Compose digest. Selected template
generators create credentials private to their creator when
`generatedSecretAudience` is omitted. Explicit additional grants remain part of
the reviewed input. UI, CLI and agent paths share the catalog default-binding owner.

## Domain and binding observations (0.3 development)

A configured check’s alert preserves a degraded result when the observer opens
the condition. Older events retain the generic failure label. Recovery updates
the same notice. Keep the 0.3 Machine Services observer and C1 reader on
matching revisions for the optional `failureStatus` event field.

The Environment health notice identifies the selected edge Machine when its
failure makes the routed app unreachable. Recovery updates the same notice.
It also names the stopped services it follows, so one outage is one notice; a
service outside that aggregate writes its own. The daemon follows the services of
a Machine that has deployed for its Home from daemon start and again when the Home
comes back, so an outage after a reboot is reported before anyone opens the app.

Configured Domain check transitions publish independent C1 conditions for probes
and certificate renewal. Each condition recovers only from its own successful
check; contributed monitor kinds use the same admitted Domain binding.

Native backup run, verification, retention and restore terminal outcomes publish
update notices, including in production Environments. Public operations,
pre-migration backups, restore safety snapshots and rollback with data share the
native settlement path. Environment and check identify the retained notice;
operation and configuration revisions remain evidence. Inventory, Test and a
successful restore preparation do not recover a failed execution check. Native
outcome uncertainty remains open until a successful execution of that check.
An explicit typed cancellation does not publish a failure. An uncertain native
outcome still publishes when the caller has stopped observing it.
The producer captures the Environment's saved health-source alert selection at
admission. If that read is unavailable, it retains the Inbox notice with the
safe reason and skips off-app delivery; it does not treat unavailable settings
as an absent selection. This source wiring awaits loaded-runtime verification.

Automation detail reads project the latest due occurrence for each current
schedule revision, with its actual start and approval hold, in one set query per
portable page. Backup freshness uses that exact trigger occurrence rather than
another trigger's Automation-wide last-start timestamp. Disabled schedules and
held approvals are distinct from never-started work. The precise
`workflow.trigger.list` backup-freshness selector opens the named Automation and
reuses the bound backup-target reader; it does not enumerate the Account.
An absent `scheduleOccurrences` fact makes this precise read unavailable;
generic lists omit `missedSchedules` rather than claiming no missed occurrence.
These optional read projections are current 0.3 development contracts, add no
persisted state, and require the current server and clients for exact freshness.

Domain health reads reuse `deployments.health.current` and the existing saved
Domain-bound HTTP and certificate checks. Reading a Domain starts no network
probe. The shared projection combines retained check evidence with the Domain's
DNS result and returns typed certificate and Needs-you facts for both people and
agents. Outside evidence remains distinct from a check on the serving Machine;
a local success cannot establish outside reachability. Missing checks and an
unreachable controller remain explicit rather than implying a healthy Domain.
For edge Caddy ingress, the edge Machine is the serving Machine: a different
runtime member can supply outside evidence. Without a separate edge, active
runtime members supply same-Machine evidence.

The native Domain Add form requires an explicit HTTP health path and expected
status, validated by `DeploymentDomainHealthCheckV1Schema`. It does not infer a
health endpoint from Compose argv or assume `/` and status 200. Provider-managed
addresses retain their provider routing input instead of native health fields.

Domain rows consume the successful native apply's `routedReplicas` snapshot: the
recorded count and complete Machine/container-name list. Missing snapshots remain
unknown; recorded routing does not establish current replica health or traffic.

Own-server member reviews retain the observed Docker engine kind in each existing
`approvedInputBasis.runtimeProjections` entry. Older receipts and generations
without that observation remain unknown. Native Domain acquisition consumes
`presentMachineAuthorityV1` and refuses Docker Desktop as `unsupported_platform`
before route setup, secret acquisition or other Domain effects. The Domains panel
uses the serving generation's same retained engine observation to show the
Desktop unavailability state before Add. Before any native observation, or for
older receipts, it keeps the engine unknown and relies on the native refusal.

Custom certificates become due for replacement at two thirds of their observed
lifetime. Known validity dates can advance the projected state when read, without
a new timer. Automatic certificates expose observed expiry without inventing a
Caddy renewal window. The underlying observation time remains visible.
For a managed public Caddy Domain, the saved certificate check keeps its served
TLS observation and reads the native renewal attempt from the captured
listener’s Machine. A failed renewal can open the existing certificate notice
while the served certificate is valid. An unavailable native observation leaves
the renewal condition open. A later successful attempt closes it when the
observed outside and listener leaves match and replace the recorded incumbent.

Saved subject health checks keep their investigation choice in the existing
source configuration. Omitting that choice leaves failures in Inbox. Explicit
`auto_start` names an existing configured Triage Action, validated against the
live configured-Action catalog when the source is saved. Only a committed opening
can start that investigation, including an observation-only Event that creates no
Workflow Run; repeated evidence, recovery and rejected observations
do not start another Session. The subject remains the diagnosis target even when
another Machine observes it.

Host-health notice targets retain the portable Home identity, so another device
can resolve the same Environment or Machine without the observer's local server
profile name.

The same notice retains the investigation outcome, including a required placement
choice, pending approval, refusal or an uncertain start. An uncertain response is
shown as “may have started” and is not retried automatically. This source-local
choice does not change Account investigation defaults or create a second Session
launcher.

The committed Event retains its original host-stamped plugin caller for the
configured Triage Action hop. That Action uses the existing caller and target
admission owners; observing a health transition grants no Session or Machine
permission and does not reuse a scheduled Workflow Run's consent.

Deploy review compares its already-resolved reference addresses with those recorded
on the serving receipt it already reads. Reference addresses are captured privately
when launch resolves them; a changed address is shown in the deploy review.
For **Connect to an app**, launch adds the app's own database login variables
to its connection URL. The export, review and receipt use the bare address.
There is no page-time cross-Environment binding read or separate read admission.
Saved-secret revision comparison uses the receipt's existing approved binding revisions and
current resource metadata, without revealing secret values or acquiring them
again. Secret bindings retain their explicitly selected revisions: update the
reference through the existing binding editor and `deployments.bindings.set`, then
deploy. An ordinary redeploy does not silently select a newer saved revision.
Unavailable evidence does not claim a change or unchanged material.
Overview and Variables show a binding warning from the Environment read's
secret scope, the same grant-coverage decision launch preparation consumes.
An installed seal can cover a Team member's deploy even when their Saved
Secrets picker has no entry for the owner's secret. The warning describes the
Environment's aggregate scope, without attributing a missing grant to a named
binding.
Agents compose the existing independently authorized Environment, content Artifact,
selected receipt and receipt Artifact reads, then use the same shared comparison.

## Pull-request preview reads (0.3 development)

The Environment query owner selects preview Environments by exact pull request
and repository identity. The GitHub plugin's `github/pull-request/preview` read
returns every matching template's preview, composing that selection with its
receipt and Domain. A child with a validated receipt copies its canonical operation
(deploy, rollback, promote or teardown); an unavailable child may have no receipt.
An unavailable child remains visible beside successful siblings. The same private
readiness projection serves preview-status publication. A ready URL requires a
successful current preview deployment, matching repository and pull-request head
provenance, and its active Domain; caller-supplied URL text is not authority.
The typed preview state is the existing PR Overview's input through the shared
executor; the page does not derive readiness or filter an Environment inventory.

Preview templates are private Environment content. Save through the existing
`deployments.environments.update` Action with `patch.previewTemplate` (or `null`
to remove it). The Environment content owner prepares the mode-aware internal
Artifact and its existing Team audience, then publishes the final reference under
the existing authored-input proof. Generic Artifact creation refuses this internal
kind. The full input digest binds the template; the metadata digest preserves the
remaining patch while private operands, including the watcher selection, are
removed before Home storage.

Before enabling pull-request previews, connect a GitHub account that can read
the Project's repository through Settings → Previews → Connect GitHub. A
fine-grained token needs Contents and Pull requests (read), and Webhooks and
Commit statuses (write); the link in the connect form opens GitHub with the
permissions Happier uses already chosen. The editor uses the same eligible Connected Account inventory as Deploy on push.
It uses a sole connection automatically and lets you choose among several.
The reviewed update binds the exact chosen account to the watcher setup Action.
The Home attaches the PR admission listener and the receipt watcher to the
template Environment. Settings reads the attachment for the selected Environment.
Turning previews off keeps the pull request listener while a preview is open, so
its close still removes it; with none open the listener is switched off, also
when the last one closes later. An open preview takes its template's current
plain variables with the next push. When its database never started or its first
data copy was put back, that push starts and copies again into the same database
and then deploys. Until the app itself runs, the preview's published status stays
pending. Previews moved to another target start new ones there. Removing the
template withdraws both through the Environment's Automation lifecycle. Retained
inline enrollments acquire the same attachment when the Account opens their
existing definitions. Their trigger identities, source checkpoints and private
Workflow content remain intact. The attachment is for lookups. The enrollment's
private content also names the template Environment and its owner, and the claim
starts a preview only from that Environment. On an encrypted Account, Create
compares the same owner when it reads the template, also when a reviewed Create
runs later. An enrollment without a saved owner asks the person to change a
Previews setting, for example to turn Previews off and on.
The Home lists candidate previews of a pull request. The claim updates or removes
only an Environment whose own content (`previewProvenance`) names this template,
repository and pull request. When a closed pull request has candidates and none
matches, nothing is removed and the Run fails with `target_mismatch`.
After a preview Create, the daemon opens the Environment the Home answered with
and compares its `previewProvenance` with the prepared one. A repeated Create may
answer with the first Environment. Any other Environment ends with
`target_mismatch`, before variables are saved or anything is deployed.
A target link's private content names its Environment too (`environmentId` in the
header). A link that names another Environment ends with `target_mismatch`, for a
person and for an automatic step. On an encrypted Account, an automatic step also
refuses a personal link saved before links carried this name and asks the person
to create the Environment again. A person can still press Deploy with such a link.
Account labels and references are available during setup. Credential material
stays with the Connected Account owner. The review explains that a reachable Home
also receives pull request events for the selected repository. The next reviewed
Preview save adds that subscription to the product-managed repository hook and
preserves its push subscription. Disabling previews removes that subscription
when no other Preview uses it. Signed pull request updates use the existing
durable Automation receiver. A Home GitHub cannot reach compares the heads of
open PRs that have a serving Preview against their serving Receipts in the
existing repository poll. Turning previews on applies to new pull requests.
It does not backfill pull requests that are already open. A changed head
deploys the exact new commit. Own-server previews fetch the approved head
from the base GitHub repository's pull request ref and verify its commit
before exporting the source.

In 0.3 development, the Home checks for a public HTTPS ingress before saving a
managed GitHub Deploy on push trigger. When ingress is unavailable, the save
returns `github_webhook_home_unreachable` and the person can deploy manually or
ask an Agent to deploy. Deleting the Environment disables Deploy on push rules
linked by its setup. Environment managers can create these rules from the
Environment's Triggers section. People with deploy access can also use Deploy
from CI.

Agents can read options using `deployments.environments.update` with
`mode: "preview"`, `previewWatcher: "options"` and the proposed enabled
`patch.previewTemplate`. Include the chosen `previewWatcher.options[].value`
as `previewWatcher` when submitting the reviewed update. A sole connected
account can be inferred by the controller. An existing purpose binding can
still supply the account when the caller omits a choice. No connected account
refuses enablement before the Environment content is written. GitHub resolves
repository access when the admitted watcher is set up.

Preview Create materializes the template's explicit variable blueprints through
the existing reviewed bindings continuation. Fork previews retain only explicit
plain values and deployment facts; they inherit no Saved Secret references,
Environment references or data selections. Their exact commit is reviewed on
Create, with Deploy as its reviewed child, before allocating the child Environment
or preparing source and images. The same admission checks the actual build and
runtime Machines against their complete Environment inventories and refuses
Production workloads or incomplete placement facts.

The selected wildcard Domain supplies one expanded hostname and planned URL.
Explicit `domainUrl` and `primaryUrl` deployment facts may use that URL before
the child route exists. For fork Create and ordinary Deploy using a preview
template, the controller captures the selected template Domain fact before
native preparation. Route creation follows successful deployment through the
ordinary Domains Action. The planned URL alone gives no serving, DNS or TLS
readiness.

For an ordinary Environment, the controller reads the saved Domain for
`domainUrl` and the sole Domain serving the primary service for `primaryUrl`.
Only Domains on the selected runtime target are eligible. Native preparation
captures the URL and Domain revision before review. The build, runtime members
and approved retries use that captured URL. Editing or detaching the Domain
after deployment leaves the reviewed value in place until the next Deploy.
Rollback uses the selected deployment's retained facts.

In 0.3 development, saving a GitHub preview template also enrolls an ordinary
sibling Workflow for `deployment-receipt-changed`, alongside the PR lifecycle
source. It observes the template's preview children and passes the receipt's
Environment and Deployment ids to the existing Forge preview-status Action.
Its private Workflow retains the configured Account reference and repository
configuration, never credential material. Resaving refreshes that configuration
and reuses the Workflow identified by its qualified Action, Home and template.
Disabling new previews leaves both sources enabled for retained-preview cleanup
and status publication; removing the template configuration does not disarm them.

## Railway managed databases (unreleased 0.3)

Choose a Railway project and environment with the Railway Connected Account,
then create a PostgreSQL or MySQL template service. Railway returns a workflow
ID. Inspect the exact service and confirm the link to the Happier Environment
after creation. If the create outcome is uncertain, check the Railway
environment before trying again. You can link a service you confirm there.

For a Railway app in the same project and environment, the Variables flow adds
a private service reference using the linked database. Review the variable
name and any replacement before saving. Apply the app's Railway changes to
use the new value. Saving only a managed database login updates the Environment
binding and seals the Saved Secret to its controller. The Railway app's Variables
and runtime Link revision stay as they were.

Workbench can list the linked database. Reads and writes both reach it at the
service's Public Networking TCP proxy, over TLS with the server identity
unverified. Reads use the limited login; writes use a separately reviewed login
whose host and port must be that proxy. Only the login's user name and password
are used, so options in its URL cannot turn TLS off.

A Railway database can only be unlinked in Happier, including one created there:
its Link is confirmed after creation and never records Happier as the creator.
Only a Link with `providerResourceOrigin: created` or `createdBranch` can be
deleted, as Neon and Supabase record for what Happier created. Unlinking, or
deleting the Environment, leaves the Railway service and its volume running and
billed. The Environment's delete review names the provider as left as is. Delete
the service and its volume at Railway, or delete the whole Railway project with
the `project-delete` Action, whose review lists its resources.
An older receipt that recorded a volume outcome still shows it as
`investigation.volumeRemoval` in `deployments.receipts.get`.
[Railway database reference](https://docs.railway.com/databases/reference) ·
[Railway TCP proxy](https://docs.railway.com/networking/tcp-proxy)

## Database operations (0.3 development)

UI and agent SQL use the semantic `database.statement.run` Action. A selected
`deployment_service` target names the Environment, serving Deployment, target
Link, service and database. Its database name comes from that Deployment's
retained input basis, not a newer Environment draft or a neighbouring database.
SQL and parameter values stay in the protected Action input; the public admission carries only the
exact Environment, Deployment, target, Machine and installation references and
the Action's canonical read/write access class.

Workbench target discovery on a Machine uses the signed contributed Action to
read the serving Own Server receipt on its current runtime installation. The
Environment and Artifact routes apply the requester's existing access. A
Database detail page acquires the Environment once through its selected
Database read. That read resolves the native service or the exact managed
data Link, opening only the selected Link's Artifact. It requests size only
for the selected native service. A retained detached Link shows its cleanup
controls, with no Workbench discovery or ordinary Database operations.
Environment-wide discovery remains available to the Workbench chooser.

The controller projects Production protection from the admitted Environment
into the native and managed database descriptors. Staged Changes uses that
fact for the destructive review treatment.

Environment managers set **Database access** in Environment Settings. The
editor audience can be disabled, restricted to Project managers, available to
Project members who can deploy, or chosen from its people, groups and Teams. A Preview inherits the
editor audience and agent level from its template. Home evaluates the selected
target against that policy at request admission. A change takes effect for the
next request. A write already admitted can finish.

When an installed Workflow reads a selected database, Home uses the Account
that started the Run and the Environment's database agent policy to admit the
read. The signed Action binds the Environment, target and receiver so the
installed executor can obtain the selected read-role credential for that leaf.

The existing service Exec owner supplies native container reachability to the
shared PostgreSQL or MySQL driver. Shared dialect modules own statement admission,
parameter binding and typed ordered result decoding. Reads use the dedicated
read-role credential and a read-only transaction; read operations never acquire an
administrator login. Results preserve duplicate labels, NULL versus empty text,
exact integers and binary values. Parameters are ordered typed values, with no
native-client named-variable translation. Cancellation reaches the driver and
the native service connection. Deployment size and restore checks call the same
shared operation functions in process and do not load the optional workbench
runtime.

Neon opens the linked branch's direct endpoint with the shared PostgreSQL
driver. Supabase's restricted management transport uses
the shared PostgreSQL catalog queries to list schemas and relations. Arbitrary
read statements have unknown native field types and explicitly unproven
completeness. Unsupported operations return typed unavailable results.

Managed writes bind an existing direct connection Saved Secret through
`deployments.bindings.set`, with `purpose: 'dataRole'`, the selected
`targetLinkId`, and `role: 'write'`. The existing credential owner opens only
that binding under the signed Action's write access class and checks its engine
and database against the selected contribution's declared engine and the admitted
database. A missing binding returns
`write_connection_setup_required`; setup does not acquire an administrator login
or create a new secret. Read-class work uses the target's dedicated read role or
restricted read-only endpoint. In 0.3 development source, a managed target
receives the daemon's existing database engine service for both read and write
opens. The target adapter selects its transport and supplies the credential for
the admitted access class. Direct managed MySQL uses the same native driver
as Worktree and manual MySQL. The shared drivers preserve native fields and
transaction commit and rollback for direct connections.

For a managed PostgreSQL or MySQL target that supplies a direct SQL endpoint to
the Workbench, a missing limited login returns `read_role_setup_required`.
In 0.3 development, Supabase keeps its restricted Management API reads until
the selected database has a read-only role binding. Those reads list tables and
run read-only SQL. Structure, Rows and Insights return `read_role_setup_required`,
and opening a table offers the same setup.
If an existing read-only binding matches the previous direct address for that
branch and database, Workbench offers **Set up read-only login** to rebind it.
The controller verifies the current endpoint and the login's read privileges.
The [Supabase SSL guide](https://supabase.com/docs/guides/platform/ssl-enforcement)
describes the database CA.
The Workbench offers two Actions. **Attach read-only database login** selects the
exact revision of a Saved Secret containing the login's connection URL. The
controller checks the URL against the linked database and verifies the account's
read privileges before binding it. **Create read-only database login** opens the
admitted write connection to prepare the engine's role and grant statements.
Review those statements before applying them. The controller always uses TLS
for the provider-selected endpoint, for the reader and for the role-setup writer,
and keeps generated authentication material private. Connection URL options
cannot relax it. The provider's `readRoleEndpoint` declares one trust mode, and
the connection owner in `packages/databases/src/connection.ts` honours only that
declaration, with no retry in another mode:

- `verified` (default) authenticates the certificate chain, optionally against
  the provider's `ca`, and the dialed host name. Verified MySQL refuses an IP
  literal host, because mysql2 3.24.6 checks identity only for a DNS name.
- `encrypted_unverified` requires TLS but authenticates neither chain nor name.
  A plaintext-only server is refused. Read setup results and the connected
  database descriptor carry `endpointTrust: 'encrypted_unverified'`. Workbench
  shows the same notice when you review staged writes.
  A network
  attacker between the controller and the endpoint could impersonate the server
  and capture the login.

After role creation, the controller saves the connection URL and uses the
reviewed binding child to attach it. When the child's preparation refuses a
revision conflict, before it publishes its Environment candidate, the
controller retries the binding at the current revision while the destination
and its read-only binding are unchanged. A conflict from the Home commit, after
publication, is never retried: the published candidate would carry the older
Environment content over another person's edit. If setup still fails, the failure
retains the typed cause and the Saved Secret selection when available.
Workbench opens the existing-login picker from that result.

A provider endpoint failure that is a typed plugin error reaches the person as
is; other failures settle as `database_connection_unavailable`.

Railway declares `encrypted_unverified` for its public TCP proxy (owner decision,
2026-11-23). Its PostgreSQL template signs the server certificate with a CA
generated inside the container for `localhost` and the private domain only.
MySQL's autogenerated certificate also lacks the proxy name. The adapter reads
the exact linked service's proxy through `tcpProxies(serviceId, environmentId)`
and returns `database_public_networking_required` when that service has no
proxy for the engine port. It never turns on public access.

Both Actions use the existing managed data-role binding and
its Saved Secret custody. Agents use the same Actions and approval rules.

The canonical psql input admission API has explicit query and dump modes.
Dump mode accepts multiple SQL statements and PostgreSQL plain-text COPY data
through its exact physical `\.` terminator, using the same incremental scanner
for strings and byte streams. It refuses executable client commands and
`COPY PROGRAM`. The exact whole-line `\restrict` and `\unrestrict` directives
with alphanumeric keys are admitted only in dump mode, as emitted by
[PostgreSQL plain dumps](https://www.postgresql.org/docs/16/app-pgdump.html);
[psql owns their key matching](https://www.postgresql.org/docs/16/app-psql.html#APP-PSQL-META-COMMAND-RESTRICT).
Query mode continues to refuse client commands and additional statements.

Results use the existing public Action response envelope limit from
`actions/externalActionLimits.ts`. The shared result owner preserves the rows
that fit together with typed completeness and continuation information. It does
not claim that a restricted provider response is complete, introduce a separate
row-count cap or alter the person's SQL with LIMIT.

The dedicated `happier_ro` login is a database security boundary. Its Saved
Secret password is configured through the ordinary reviewed
`deployments.bindings.set` data-role effect. Bootstrap validates role authority
once, refuses privileged existing accounts before changing their password, and
keeps a newly created MySQL account locked until its grants are validated.
A refused new account remains locked for the database owner to reconcile.
PostgreSQL 14 installations whose PUBLIC schema grants CREATE require an owner
to configure schema privileges before setup; bootstrap does not change shared
PUBLIC privileges. Ordinary queries consume the admitted sealed read-role
credential and retain the read-only transaction on every fresh native session.
When the read binding is missing, Workbench offers Environment managers
**Set up read-only login** through that reviewed Action and retries the read
after the binding settles.

Own Server PostgreSQL and MySQL edits use the separate `happier_rw` binding. If it is
missing, Apply returns `write_role_setup_required` and the Workbench offers
**Set up write login** through the same reviewed bindings Action. On PostgreSQL,
for an eligible non-superuser database owner, bootstrap
configures a `NOINHERIT` login and the write transaction sets the owner role
locally. With a superuser owner, bootstrap grants access to existing relations
and sequences and sets default privileges for future objects owned by that
owner. On MySQL, bootstrap grants `SELECT`, `INSERT`, `UPDATE`, `DELETE`,
`SHOW VIEW`, `CREATE`, `ALTER`, `DROP`, `INDEX`, and `REFERENCES` on the exact
app database. The login has no global, user-administration, or host privileges.
A new login is unlocked after its grants pass the write-role check. Once setup
succeeds, the person can retry the staged changes.

A controller can dispatch that reviewed setup to the serving Machine through
the existing signed deployment child. The exact admitted proof and executor's
local cancellation govern continuation; a prior deploy receipt does not stand
in for a bindings review. Query reads likewise retain their exact signed scope
without repeating Source permissions during the admitted finite operation.

In the 0.3 development Workbench, a watched own-server database keeps its
verified session while the view is open. The target daemon holds native
admission during session setup and each database operation through settlement.
An idle session leaves the native keys available to another operation.

Each Workbench database request takes its access decision from the selected
Environment on its Home. A Preview and its database companions inherit the
template's database editor selection and agent access level. The signed result
carries the exact target, the requester's access and the policy owner's
Environment and revision. Removing an editor takes effect on their next
request. An admitted finite operation keeps its installed credential custody
through settlement.

Managed data targets declare their read-only query Action in the plugin's data
role contribution. The shared UI preserves the recorded credential principal
and dispatches to the Environment controller with the same result contract.
The admitted project, branch, and database identify the query target. Supabase uses its Management API's
[dedicated read-only query endpoint](https://supabase.com/docs/reference/api/v1-read-only-query)
with PostgreSQL positional parameters in a JSON array. It verifies the
endpoint's current database before submitting a catalog query or a person's
statement. Catalog pages use the shared dialect's ordered projection and
continuation. Arbitrary statements explicitly report unknown completeness
because the response lacks completeness and empty-result column metadata.
Neon has no restricted read endpoint: reads open the branch's direct address
with the read-only login bound to the managed target, over verified TLS, and
Neon Management credentials alone are insufficient. Without that login the
Workbench offers the read-only setup described above. Real Neon and
Supabase tenant journeys remain release checks. MariaDB native queries
return `mariadb_read_role_authority_unproven` while its implicit PUBLIC-role
bootstrap authority remains unsupported. Neither limitation falls back to a
writable credential.

## Runtime overview
- **App server:** Fastify + Socket.IO. Published `relay-server` images run the packaged server binary and embed the web UI; source-based `server` images use the repository start script.
- **Database:** selected independently by `HAPPIER_DB_PROVIDER`; prebuilt images include SQLite and Postgres.
- **Socket fanout:** in-memory by default; optional Redis Streams for multiple API replicas and split workers.
- **Files:** S3-compatible storage or local disk, selected by `HAPPIER_FILES_BACKEND`.
- **Metrics:** Optional Prometheus `/metrics` server on a separate port.

In 0.3 development, Linux Node servers ask the native allocator to return free pages
after a major V8 collection, independently of the metrics exporter. The runtime
GC observer permits one asynchronous release at a time and disconnects at
shutdown. This reduces glibc residency after allocation churn; it does not force
garbage collection or limit the live working set. Native maintenance is best
effort, with failures logged without interrupting server startup.

## Public-profile operations (unreleased 0.3)

`app/account/profile/publicProfileContext.ts` resolves request-effective public
ingress and report contact. Publication requires both
`HAPPIER_PUBLIC_SERVER_URL` and `HAPPIER_PUBLIC_PROFILE_REPORT_URL`; the latter
accepts HTTPS or mailto and is Home-editable unless the deployment environment
fixes it. `HAPPIER_ACCOUNT_SERVICE_DISPLAY_NAME` supplies the visitor-facing
service name, falling back to the ingress hostname. Generated URLs retain the
configured ingress prefix. `account.publicProfiles` is advertised by default on
supporting servers, with `HAPPIER_FEATURE_ACCOUNT_PUBLIC_PROFILES__ENABLED=0`
as operator opt-out. No configuration publishes an Account automatically.

The shared key-holding Action preparation builds the public-eligible Usage
snapshot and compiles the selected private layout into an inert applied edition.
The server owns publication storage and anonymous HTML, JSON, badge, card and
social-image delivery through `registerPublicProfileReadRoutes.ts`, independently
of optional web UI mounting. Each finite read admits current feature, policy,
publication and restriction state before validators or rendering. No private
Account credentials are used by anonymous visitors.

`publicProfileModeration.ts` owns Home-authorized restriction and restore plus
Activity. Owner edits cannot remove an operator restriction. Restore only clears
that restriction; it cannot recreate an edition erased by Unpublish.
`publicProfileHandleReclaim.ts` delegates identity mutation to the canonical
username owner with the exact reviewed handle, reason and owner notice. Reclaim
withdraws publication and releases the handle without a hold. Voluntary release
also permits immediate reuse; rename preserves publication at the new handle.

Development publish/render/restrict/restore are consumed paths. Native blocking
Ask-result delivery, actual scheduled daemon refresh and supported version-skew
validation remain integration obligations; real public HTTPS, crawler and
external-cache behavior remain release checks. See the
[operator setup](../apps/docs/content/docs/self-hosting/env.mdx#public-profiles),
[moderation guide](../apps/docs/content/docs/self-hosting/home-administration.mdx#public-profile-moderation-in-development),
and [compatibility boundary](compatibility.md#public-profile-integration-boundary-03-development).

## Own-server application deployment boundaries (0.3 development)

The Store's Compose/image entries can choose an existing Project or open
`/deployments/new` with the shared Project choice and Environment draft. New
Project intent reaches `deployments.environments.create` through the ordinary
preview and confirmed invocation; mounting or editing the draft creates no
Source. The create result's `projectSourceId` addresses the resulting Environment
without a read-after-write discovery step.

Repository-backed platform Environments use the existing
`deployments.environments.create` Action with
`definition: { from: 'repository', ref: 'main' }` and no `firstTargetLink`.
The ordinary Project, protection, purpose, deployer and controller inputs still
apply. Create stores a protected repository definition without fabricating
Compose or a native runtime target. Inspect the provider against the created
Environment and link its returned provider content with `deployments.targets.link`;
the recorded target principal and repository-access observation remain the
authority for provider operations. Deploy selects an exact repository commit
through the existing source-intent owner. Platform Publish accepts the same
absence of Compose; own-server Publish, first-target creation and native
receipts retain their required Compose selectors. These are unreleased 0.3
contracts and require matching development components.

UI, CLI and agent Link preparation use Protocol's
`buildDeploymentTargetLinkInputV1` to replace private provider operands with the
published Artifact reference. Link inventory, Environment-read and association
validation refusals carry an optional `diagnostic` with the failed step, a known
top-level field (or `$input`) and a closed rule code. The Home projects these
facts from its validator; hosts retain them without exposing submitted values,
unknown property names or validator messages.

First-target Environment creation and later own-server target linking offer
`machines.managed.retention.update` to keep each managed allocation until
explicit deletion. The existing reviewed-child admission presents the exact
allocation revision and preserves `wakeOnAcceptedMessage`; preparing the offer
does not change retention or Account defaults. Home's saved enrollment
inventory determines whether there is a managed allocation. A manually
enrolled Machine has no allocation to change and links with the defaults
without reaching a managed controller. `managedRetention: 'keep'`
declines the offer and retains the current lifetime policy. An accepted
until-delete change goes through the managed mutation owner, which returns
`provider_unavailable` when that policy is unsupported. Finite-lifetime
providers remain usable when the person keeps their existing policy.
For a scoped execution credential, Home admits only the filtered allocation
lookup and the exact installation-signed retention child through the original
requester's deployment root. It does not replace that credential with host
Account authority; the managed mutation owner retains its ordinary access,
revision and provider-policy checks.

The unreleased own-server target is being connected through the existing
deployment Actions, not a separate command/effect dispatcher.
Home carries its effective Machine admission role in the signed Action root;
the host consumes it once when admitting the stored deployment definition.
Create uses Machine Use only to carry the original Account Action to its host;
the host's existing definition admission requires Manage before preparation or
creation and returns `deployment_access_denied` for a Use requester. This also
applies to authored and prepared Create inputs on a foreign Machine.
Host admission permits Machine Use for an existing deployment's stored-definition redeploy,
rollback and deployment-scoped `deployments.restart`, not creation or definition
overrides. Machine-wide service control remains Manage-only. Restart selects
the Environment's captured native installation and reuses its existing restart
effect; it does not acquire source or publish a candidate.
The Environment's deployer policy still applies: Machine Use is sufficient only
on the Machine-access side and does not bypass a managers-only Environment.
Definition and placement writes also require the requester's effective Machine
Manage grant, including grants inherited through a Team, as well as Source
management. The server decides this at the existing definition-write admission;
it does not infer the requester's role from the Source owner's access or repeat
the decision during an admitted deployment. Opaque encrypted definition changes
need the same admission because Home cannot prove that their definition stayed
unchanged.

Creating a Team-owned Source requires the Team's settings-management capability.
Ordinary membership and a ready Team Machine grant do not grant that authority.
In 0.3 development, Create preparation preserves the Source owner's existing
`source_access_denied` refusal through authorization and Action invocation;
the authorization endpoint returns HTTP 403 before dispatch or approval.

For a Team-owned Source, placement also requires an explicit Machine grant to
that Team. A member's personal Machine ownership does not supply the Source's
custody. In 0.3 development, missing Source custody returns `machine_unavailable`
with `diagnostic.requiredFact: source_machine_use` and
`diagnostic.remedy: share_machine_with_source_owner`. A definition admission
refusal records `effectAttempted: false`; prepared Environment-create approval
history retains that diagnostic bound to the reviewed Machine and role.

A stored Compose definition requires no requester checkout. For platform
targets that declare a repository requirement, the wizard and Use a platform
offer repository definitions, and Link returns
`deployment_target_requires_repository_definition` for a stored definition
before it creates a provider resource or associates a target. A repository
on the Project does not change how an Environment obtains its definition.
Stored definitions can run on an own server. Native repository
definitions retain repository and Compose selectors, but no
Manage-approved workspace root or commit, so their Use redeploy remains refused
with a typed result. Requester-chosen workspace roots remain physical-owner-only
at the shared native/upload source acquisition owner. Missing signed role never
grants Use deployment authority; existing owner/Manage behavior is retained.

In 0.3 development, Machine Services can discover and watch standalone Docker
containers visible to the daemon's Docker connection. A Watch retains the
engine ID and full container ID through reads, controls and logs. Containers
with a Compose project label appear through the Compose project's watch path.

In 0.3 development, stored Compose from a catalog, paste or definition edit
keeps file references and relative bind sources within the captured source
folder. A source that depends on a path outside that folder needs a repository.
Adopting a watched native Compose project preserves its resolved absolute bind
sources. The captured target link associates the definition with the original
installation, Docker engine and project. The native renderer checks the exact
service, source, destination and mount mode on that project before reusing a
bind outside the captured folder.

In 0.3 development, native Compose resolves relative build contexts from the
first selected Compose file's directory. Dockerfiles resolve from their build
context, following [Docker Compose's path rules](https://docs.docker.com/reference/compose-file/build/).
`nativeComposeLifecycle.ts` supplies that project directory to native Compose
normalization for both build and runtime; source-manifest validation remains
relative to the immutable repository root.

`ownServerDeploymentTarget.ts#createOwnServerDeploymentTargetForHost` delegates
to one executor. Its host runtime borrows the daemon's mounted
`projectManagedServices` owner; it must not construct another supervisor.

In 0.3 development, an own-server Environment's Settings includes a migration
editor for its service, literal command arguments, optional pending check,
backup choice and existing failure-recovery policy. Commands use one argument
per line and run without shell interpretation. Save uses the ordinary
`deployments.environments.update` Action; removing the command sends
`ownServer.migration: null`. The canonical content patch removes that property
while retaining the other saved policies. Protocol owns the shared migration
policy schema, and deployment-protocol consumes it for stored content. Command
arguments remain private content and are omitted from the server-readable
metadata patch for an E2EE Environment.

The development native executor runs a declared migration once on the first
runtime Machine through P30's admitted candidate command. Configure its optional
pending check in `ownServer.migration.pendingCheck.argv`. Exit zero means no
pending work and skips both backup and migration. A reviewed project command
returns exit `7` only after confirming pending migrations from the tool's
documented result. The executor then honors `ownServer.backupBeforeMigration`.
Other completed exits record a failed pending check and stop before either
backup or migration. An `outcome_unknown` result refuses the deployment and is
never replayed or treated as pending work. With no check, migration runs under
the same backup and failure policy. New configurations default to backup before
migration and Ask after a failure. With `restoreBackupAndRollbackCode` or
`rollbackCodeOnly`, a failed rollout issues the existing rollback Action as a
reviewed child bound to the Environment, the retained deployment and the failed
rollout's request key. Both run under the approved rollout. With backup recovery,
the controller selects the snapshot recorded by the failed rollout and verifies
the restored database before checking the retained application during activation.
An unavailable backup destination or tool returns a typed refusal. Code-only
recovery restores the retained release and keeps the migrated database.

Forward startFirst now consumes P30's healthy physical candidate,
the complete Domain leg reader and the existing Caddy switch adapter; only an
acknowledged switch permits Docker-owned incumbent retirement. An unknown
switch retains both generations for next-admission reconciliation, without a
replay store. The same native `activateStartFirst` path accepts an owner-observed
retained target for reverse cutover, including a stable project: it switches
routes to that generation before witnessed retirement of the losing generation.
An unacknowledged reverse switch preserves both generations. The executor now
consumes the admitted member Domain read purpose and reconstructs retained U
from its captured inputs and original native generation. If U was retired,
Compose reactivates it before the same native owner's observed-target cutover.
The same native observer's retirement-custody purpose identifies the losing
generation independently of its readiness, retaining exact native
configuration, pinned image, engine, project and replica identity. It reports
unverified health rather than lending an activation certificate. This allows
healthy U to replace an unhealthy B and retire B after the route acknowledgement;
the default observation and activation of U still require native readiness.
The development composed executor proves this cutback; loaded native journey
and review obligations remain separate.

Native admission also has a protected-stage option for swap through
verify-or-undo. A real job Stop during that boundary reports `stop_pending` and
is forwarded after the stage and its admitted children settle; unstarted sibling
stages are refused. Explicit force-stop still aborts immediately. Source, Exec
and retained-secret lifetimes must use that native owner's forwarded cancellation
signal, not an independently cancelled or detached consumer signal. These are
development producers. Public restore and failed-candidate restoration consume
the native restore owner and verify recovery before code rollback; unavailable
recovery fails explicitly rather than becoming code-only recovery. Backup-enabled
migration obtains repository and database operands from the installed destination
Action and P42 binding owner, then backs up the captured serving generation before
running the migration. An unavailable destination or serving generation refuses
the required backup. Security review does not gate development QA.

In 0.3 development, only `deployments.backups.configure` with `initializeAndSave`
creates a repository, and only when the pinned restic 0.19.1 `cat config` returns
exit 10. `save` persists a setup only after it read an existing repository, so
every saved setup has one. Restic classifies S3 `NoSuchKey` as absence; wrong
passwords, access denial, connection failures and unknown outcomes never trigger
initialization. No backup run creates a repository: Back up now, the nightly run,
the backup before a migration and the safety backup before a restore fail with
`backup_repository_missing` when none is there, for example because the disk that
holds the folder isn't mounted. Inventory, verification, pruning and
restore-source reads fail with the same code. Its recovery opens the Environment's
backup settings, and a failed run's Inbox notice states it. Restore
preparation retains the recorded repository's S3 region and addressing options.
This follows restic's [exit-code contract](https://restic.readthedocs.io/en/stable/075_scripting.html#exit-codes)
and pinned [S3 absence classifier](https://github.com/restic/restic/blob/v0.19.1/internal/backend/s3/s3.go).

For a linked Supabase database, the admitted provider adapter reads the selected
database's schema and object ownership. It combines Supabase CLI dump exclusions
with the observed provider owners, and counts project-owned objects in excluded
schemas. The managed PostgreSQL host selects the project schemas and extensions
in one native archive and records its scope on the retained manifest. Verification
checks that archive. Restore uses its retained bytes and applies the same capture
path to the current database for the safety backup.

No incomplete path may substitute recreate for a reviewed startFirst. Connection
overrides use P42's protected runtime carrier, not host environment variables.

The development host transition boundary projects Protocol domain failures into
the existing Action failure envelope once: `ok: false`, a required `errorCode`
and `error`, with the original domain facts in `details` (including quota facts).
Native rollout, executor, build and teardown consumers use that same result;
they do not guess a code from a missing field. Successful native continuations
require a receipt ID and revision. Pending deployment admission is not a native
transition acknowledgement or a child execution success.

Development-source Machine Services group-header reads use the existing
`deployments.environments.list` Action with `environmentIds`: a nonempty exact
set of visible Environment owners. Inventory callers omit that field. The
server applies its existing Source disclosure owner before paging, and its
opaque read cursor remains bound to the Account, Home and selected filters,
including the exact ID set. These reads do not expand latest Deployment receipts;
the Account loader opens only the requested Environment Artifact headers, not
bodies or history. An internal empty vector means zero demand and zero HTTP;
the public Action rejects it before deployment GET encoding can turn it into an
unfiltered inventory request. The shared controller coalesces equivalent ID sets and
routes Environment metadata changes only to matching sets. Rendered Services
grouping and the Environment destination remain separate composition work.

The development-source Services presentation-data owner permits Environment
health attention only when its header can be opened. The row and underlying
service health remain available to their observers. Missing headers do not prove
access denial: the Services hook retains the Environment reader's typed result
and existing Retry; partial content stays `deployment_content_unavailable`.
Only the reader's explicit access-denied result is presented as denied.

Development Environment content owns its name. Writers project `content.name`
into the private Artifact `header.title` in the same content write, including
template application and edits after a rename. Deployment collections open the
visible page's Environment content in one deduplicated Account Artifact batch.
Their titles and the detail page use the same canonical `content.name`, so legacy
placeholder headers display correctly without a migration or backfill. Services
header consumers retain the writer's title projection.

The development-source read controller projects receipt-derived chip facts through
`acquireReceiptChip`, borrowing its existing exact receipt lease. The chip retains
the receipt's state, operation and Action operation identity. Session surfaces use
their scoped Action operation's deployment domain reference, rather than attaching
every deployment of the Session's Project. PR surfaces select the saved P44
`previewRepositoryId` relation and exact `previewPullRequestIds` through this same
list owner. Both operands are required together; an internal empty vector issues
no request. The Environment page instead selects its preview children with
`previewTemplateEnvironmentId`, using P44's admitted template relation without
requiring open PR identities. Both selectors filter at the existing relational
list owner before pagination; neither scans inventory. Each demand opens one
page, with explicit continuation bound to its selection. This optional template
selector is a closed, non-ignorable development V1 input: an older strict server
refuses it rather than falling back to an unfiltered list. It changes no persisted
or response shape and has no supported `0.2` predecessor path.

Joining hooks borrow an already-active Environment's current snapshot without
re-reading it. Once all demand closes, reopening retains the existing fresh-read
behavior; pushed changes and explicit recovery still refresh the shared owner.

Demanded Environments, Domains and data-services pages carry `projectSources:[{id,name}]`, projected
from the Sources already loaded by admission and deduplicated for the visible page.
The opened collection exposes `item.projectSourceName`, without a local checkout,
Source-catalog crawl or extra Source read. Source names retain their existing
disclosed metadata exception for both Account modes (see [encryption](encryption.md));
this does not copy them into Environment storage or create a new encryption rule.
Legacy responses without the projection yield an unknown/null name. Existing
Source-change notifications refresh only the demanded deployment read owner.

The same already-opened, mode-aware receipt header supplies
`item.currentDeployment.title`. This is the latest attempt, not necessarily the
serving version. `item.liveVersionTitle` is present only when that carried receipt
matches the runtime TargetLink's `activeDeploymentId`; otherwise it is null.
The version-title projection stays with the latest-attempt header; the separate
serving receipt below supplies the address without changing that title contract.

The already batched latest-attempt body also supplies
`currentDeployment.commitSubject` and `currentDeployment.source` through the shared
receipt source-facts projection. They are omitted when its private content cannot
be opened; a captured body without a subject reports null. No per-row source or
receipt lookup is added. The existing `requestedByAccountId` identifies the Account
principal; it does not identify a Git author or distinguish a person from an agent.

For a Cloudflare Pages Git build, the private Receipt source label uses the commit
reported in the saved provider observation. When the provider reports no built
commit, the label is unavailable. The requested commit remains part of the private
request. Recorded source equality compares Git commits, stored Compose digests,
or folder manifest fingerprints. If either label is unavailable, equality is
unavailable. Client consumers read these facts from the opened Receipt body.

Ordinary inventory pages also carry `servingDeployments` and `liveAddressDomains`
from the selected runtime link and current, nondeleted Domains. Their private
Artifacts join the same mode-aware batch as Environment content and latest-attempt
headers. The opened item's `liveAddress` uses the existing live-address resolver:
an older serving receipt remains authoritative after a failed latest attempt,
platform URLs come from its recorded observation, and native addresses come from
its matching current Domain. Missing legacy metadata or unreadable required content
leaves the address omitted; a known unresolved address is null. Exact-ID Environment
header demand reads no receipt or Domain content.
Header batching, continuation and Source disclosure remain with their existing
owners; rendering and loaded-surface evidence remain with the surface owners.

`acquireActivity` uses the same list Action's metadata-only `projection:'activity'`
read for the current Home or one Source, without inventory paging or Artifact
reads. The server selects the latest receipt per live Environment and admits its
distinct Source/state groups through the existing Source access owner. It exposes
only running/failed facts. A failed older attempt does not survive a newer success
in this summary. Navigation consumes `acquireActivity`; individual collection
rows expose chip facts, never a competing page-local badge summary.

In unreleased 0.3 source, creating a plugin runtime link in either a production or
non-production Environment enrolls the Machine-services `deployment-failed` and
`deployment-succeeded` Events as observation-only Automation sources on the
Environment controller. Cloudflare and other runtime targets use this same Event
set. Setup retains `{serverId,environmentId,targetLinkId}` and the link's recorded
`credentialPrincipal` in the existing private trigger envelope. Replaying link
creation reuses the enrollment and original configuration. Retained receipt replay
and existing Event admission deduplication handle reconnects and restarts; the
generic adapter keeps only finite attempt state in memory. Protection changes retain those sources;
unattended CI and Workflow deployments use them without a viewer or Session.
Observer setup remains a follow-up to Link: unavailability is reported without
undoing the successful Link result.
UI Link prepares its private content under the captured Account, then forwards
the original prepared Link Action to the Environment controller. The controller's
same Link completion owner performs receipt enrollment for UI and CLI callers.

Successful enrollment also returns a secret-free `failureObserver` read-back on
`deployments.targets.link`: the exact Source/Environment reference and link,
controller Machine and its observed availability, failed/succeeded Event refs,
filters, editable Automation/trigger identifiers, and pending-observation period
(null when still unconfigured). This enrollment observes receipts and discloses
through Account notices; it does not arm Agent work or apply an approval profile.
If a later enrollment fails, the unavailable result's `readBack` retains the
sources already enrolled; failure does not silently imply that nothing is armed.
The guided Agent automation separately projects its authored Event/filter,
project and Environment, supplied controller availability, the effective profile
from the approval-profile owner, and Inbox plus selected notification channels.
Unread controller/profile facts remain null. Notification channels never select
the Events that wake work. The setup review consumes this typed projection before
Agent selection, using the Event catalogue's title and the page's private Source
and Environment names. The shared guided starter carries the page's watched subject
into the existing plugin setup; health setup still requires its native health form.
For the automatic failed-deploy habit, the Environment reference and its controller
prefill the same setup owner, without exposing raw payload or watcher controls.
Guided review and saved trigger rows share the Event summary presenter. An Event
without a display label uses its declared, localized title; unavailable declaration
metadata stays generic rather than exposing the Event identifier.
`workflow.trigger.list({ automationId, triggerId })`
opens that exact Event's retained private definition through the Account-mode
owner; ordinary list responses keep private configuration closed. Observation-only
`workflow.trigger.add` can request `includeEventDefinition: true` to return the
retained definition without another read, including when it rejoins an existing
enrollment. H4 projects its filter and period from that returned definition.
Environment/Machine read Actions and `actions.policy.get` expose the other owner
facts to agents. Observation-only and guided Agent triggers retain owner pause
and removal after an Environment is deleted, through the same cleanup admission.
Authoring and re-enabling still require admission.

The SDK runner consumes the finite adapter's `result.nextEligibleAt`; it does
not supply a polling interval. The generic source configuration accepts an explicit
positive `periodMs`. This is the person's pending-receipt observation period,
editable on the same observation-only trigger through `workflow.trigger.update`;
it is not inferred from unrelated
health checks. A pending observation schedules its next attempt from the last
attempt and the saved period. A timer-only wake uses the pending Receipt identity
the observer already holds. The observe Action opens the current Receipt at
admission. A progress notification can open the Home Receipt immediately. The
next provider read remains due at the
saved cadence. A retryable transport or offline refusal parks that Receipt until
a reconnect or an addressed receipt change. A terminal refusal from the
authorized provider reader ends automatic follow with the typed reason retained
on the Receipt. The outcome remains unknown at the provider and Check status
can reconcile it later. Failure before the authorized read is reported through
the existing attention status. Once no successfully observed Receipts remain
pending, the adapter returns `null`, leaving zero scheduled idle work. In unreleased 0.3, initial runtime Link enrollment
seeds `periodMs` from the plugin target's declared `statusIntervalMs`. Vercel,
Cloudflare Pages and Workers declare one second: Vercel's client starts status
polling at one second, as does Wrangler Pages' first status wait. Workers uses
the same Cloudflare plugin declaration. Railway declares five seconds, matching
its [CLI's HTTP verdict fallback](https://github.com/railwayapp/cli/blob/e158019333149d132eebd2b2cbfbd0eacd4adfd5/src/commands/up.rs#L512-L529).
This is a plugin policy, not an API
minimum or a new global poll loop. The existing failed-receipt source alone
observes demanded unsettled receipts; sibling outcome sources consume receipt
invalidation. Terminal success, failure, cancellation and `outcome_unknown` end
scheduled observation. Settled history never invokes provider observation.
The person can still edit the saved period. Plugins without a declared interval
retain attention for pending work without a configured period.

The contribution and normalized catalog remain closed under the unpublished
0.3 direct cut: update plugin declarations/projections and their host readers
together. No released 0.2 format, database schema, timer or retry is added.
Cadence evidence: [Vercel client polling delay](https://github.com/vercel/vercel/blob/main/packages/client/src/utils/get-polling-delay.ts)
and [Wrangler Pages deployment status wait](https://github.com/cloudflare/workers-sdk/blob/main/packages/wrangler/src/pages/deploy.ts).

The Home worker schedules the first pending observation using the admitted
provider target, including Broker-backed deployments. Hosted Vercel follows the
Vercel client's elapsed-time intervals of 1, 5, 15 and 30 seconds, using the
receipt's start time and boundaries at 15 seconds, 1 minute and 5 minutes.
The saved daemon period continues to control its observation-only trigger.

The host platform adapter enriches generic committed receipt observations from
the retained receipt details, provider identity and current Environment
classification. It commits the failed/succeeded observation to the existing C1
service-health item keyed by Environment and link. Success moves that item to
unread Updates; older failures cannot
reopen it. Notice titles say deployment failed or deployment succeeded; there is
no separate recovered deployment Event. The shared service-health storage keeps
its existing `healthPhase` vocabulary. Controller changes move the public watcher
without changing the private configuration. If the new controller lacks the
plugin materialization, the source is unavailable; repeating controller selection
after installation repairs it. Unlink and completed teardown withdraw the source
at the next catalog boundary. Protection changes retain enrollment and configuration.
Production failures enter Needs you; non-production failures and
all successes update the same Environment/link item in Updates.

The generic failed-receipt observer selects pending receipts from the retained
history read on adoption or reconnect and from addressed receipt invalidations.
It invokes
machine-placed `deployments.receipts.observe({serverId,environmentId,deploymentId})`
for its link. The generic producer selects the exact TargetLink and excludes
teardown receipts for link-scoped sources. The platform's finite observe Action
dispatches the target's existing observe handler, including Cloudflare's; the
Cloudflare plugin has no separate background watcher or receipt map.
An admitted Machine background SDK call uses the runtime's own
Machine binding and existing Home dispatch, retaining the plugin caller and its
authority; `actions.execute` options do not accept a target override.
The installed controller derives the exact provider id, credential
principal and operation identity from retained content and calls the target's
declared observe Action through the existing reviewed-child owner. Receipt content
and terminal state use the same installation-signed transition and CAS as Deploy;
no second work queue or observation scheduler is introduced. A provider receipt
may settle directly from queued when its build finishes between observations;
the observer does not manufacture an intermediate running state. In current
development source, the live Deploy keeps observing its original provider build
at the target's existing cadence when viewers leave. If Home marks that receipt
`outcome_unknown` while the controller is out of reach, the live Deploy or an
explicit observation can still record the provider's final result. Queued or
running provider progress retains the unknown receipt and its released effect
slot. Success uses the captured installation, receipt revision and TargetLink
revision. A newer receipt for the target takes precedence. An admitted Stop can
record success if the provider finished before the cancellation took effect. In current development
source, own-server calls to `deployments.receipts.observe` and
`deployments.observation.get` return `unsupported_action` with
`reason: target_not_supported`, the target kind and a `deployments.receipts.get`
recovery hint. Read that receipt for its recorded result and use
`deployments.health.read` or `deployments.logs.read` for native runtime state;
native settlement stays with the rollout owner. Reassigned controllers cannot borrow an earlier accepted
installation's receipt custody; that retained-operation recovery boundary remains
separate from future-controller selection.

`deployments.observation.get` with `deploymentId` and `live: true` asks a platform
once what that deployment is doing now and returns it as `receipt.liveState`; the
settled receipt is never rewritten. The App asks when an Environment page opens and
when its serving version changes, and shows a failed answer as health **Down**.
Nothing watches a platform between those reads, so an alert needs a saved check.

An admitted Pages or Vercel Deploy Action returns its accepted operation address
and consumes the exact committed terminal Receipt on the existing host invalidation
stream. After a daemon restart, adoption of the saved source opens retained
Receipts in its assigned Environment and continues their provider reads. A
reconnect wakes that same source. Workers Upload checks the exact uploaded
version or immutable Preview in the original Action before reporting success.
A missing serving proof retains that provider identity for Check status.

Receipt admission, meaningful running/failed transitions, cancellation and
Environment deletion publish a separate bodyless `deployment-activity` fact on
the existing Account feed. Progress-only changes keep ordinary receipt wakes but
do not wake the badge. Existing receipt entity ids are unchanged, so older readers
continue receiving them and ignore the additive presentation fact. Identical
summary/chip values publish nothing. Older strict development servers refuse the
new read operands; clients present unavailable instead of dropping the selection
or crawling inventory. Rendered navigation and chips remain with their surface
owners; current source and loaded-surface validation are separate evidence.

### Vercel token connections (0.3 development)

The existing Vercel Connected Account accepts a token with Team ID left empty.
It reads all pages of the token's teams, connects directly when there is one,
or offers named teams through the existing connection configuration step. That
step continues with the staged token rather than asking for it again. A
project-restricted token that cannot list teams retains exact Team/Project ID
setup and the existing project probe. Invalid tokens and unavailable provider
responses remain typed failures. Token storage is unchanged; restarting during
the pending choice requires a new connection attempt.

### Cloudflare token connections (0.3 development)

Workers Builds requires a **user-scoped** API token with **Workers Builds
Configuration (Edit)**; account-scoped tokens are not supported. Create the token
at [My Profile → API Tokens](https://dash.cloudflare.com/profile/api-tokens).
The Cloudflare connection reports `cloudflare_builds_user_token_required` when
Workers is selected with an account-owned token. Pages, Tunnel and DNS can still
use account-owned tokens. This API token is separate from the build-token UUID
used by Cloudflare's build system to deploy a Worker. Install and authorize the
Cloudflare Git app through Workers & Pages → Settings → Builds → Connect before
configuring repository connections. See the [Builds API reference](https://developers.cloudflare.com/workers/ci-cd/builds/api-reference/).

Pages creation supports hosted GitHub and GitLab repositories. Creation and
adoption share the same observed-source readiness result; `needsGitAccess`
includes the Cloudflare dashboard grant link when the selected repository is
not connected. Choosing Git integration on an already linked Pages Environment
runs the same repository-access check before accepting the method.
A Pages project's source mode is final at creation. Git deployment
builds the latest commit on the selected branch: Review says so, the requested
SHA remains in the receipt, and the provider-observed `builtSha` is included in
its investigation source summary when available. Other forges use upload.
Pages project creation requires `Pages Write`. If the connected credential is
rejected while creating the project, Setup names that permission and opens
Credentials so the connection can be updated. A Pages Git response that reports a
missing GitHub installation opens the provider’s Git grant instead.
Before Create, the existing Cloudflare inspect Actions accept a source-choice
draft and return `preparedNative.reviewNotice` without discovering or creating a
provider resource. Inspect, Create and Prepare use one plugin-owned notice
builder for the chosen target and source method.
Workers creation supports upload and Git integration with hosted GitHub and GitLab.
Choose the repository, production branch, forge repository ID, forge account or
group ID, and Cloudflare build-token UUID in the Create form. Review explains
that pushes to the production branch deploy Production. Before writing the
connection, Create asks Cloudflare Builds to read the selected repository and
branch. An explicit Git access refusal includes the Cloudflare grant link.
Create can be retried after granting access and reads the same repository and
branch again. An unavailable access result stops Create before any provider
write. Workers Builds needs a
user-owned API token with **Workers Builds Configuration (Edit)**. A refused
Builds write reports `cloudflare_builds_configuration_edit_required` with the
required permission. Existing linked Workers Builds continue through the
existing trigger and `observeBuild` owners.

Manual-token Connect and health verify token activity, expiry and `not_before`,
then use the configured Account ID as the identity and display name. The optional Features selection checks
only the corresponding Workers scripts, Pages projects, Tunnel list or exact DNS
zone; DNS also requires the zone to belong to that Account. A retained connection
without a selection verifies the token and any already configured DNS zone. Reported manual-token scopes describe
these selected readable features, not proof of write authority.

Connect does not read token details or the permission-group catalog and needs no
API Tokens Read permission. It also avoids Account Details, whose [accepted permissions](https://developers.cloudflare.com/api/resources/accounts/methods/get/)
exclude Pages Write, DNS Write and Cloudflare Tunnel Write; no Account Settings Read
permission is required. Cloudflare authorizes each actual operation; denied
reads and writes retain their typed refusals without reflecting provider bodies.
The token guide still lists the write permissions needed to use each feature.
OAuth continues to interpret scopes actually granted by its authorization flow.

### Receipt Events for Workflows (0.3 development)

The Machine services plugin contributes `deployment-failed`,
`deployment-succeeded`, `promotion-completed`, `deployment-cancelled`,
`deployment-outcome-unknown` and `rollback-completed` through the same Event
catalog that Workflow setup reads. This is the single deployment outcome Event
set for all targets, including Cloudflare; target declarations do not name a
separate transition Event.
Their setup Actions select one existing Environment and record the setup time as
the source's start boundary. Settlements before setup do not enroll as new
occurrences; settlements between setup and first observer adoption remain eligible.
Optional private `targetLinkId` and `credentialPrincipal` operands scope automatic
link enrollment. The generic receipt producer applies exact-target and
non-teardown selection there. Sources without a TargetLink selector remain
Environment-wide.

The canonical receipt transition commits the outcome and publishes its existing
Account-change receipt identity. The daemon converts that identity into a
content-free `@happier/deployment/receipt-invalidated` Host hint. The plugin reads
that exact receipt through the existing Action; adoption and reconnect page the
durable receipt list for recovery. Settled receipts add no polling timer or
second outcome store. Pending link receipts use the finite observer and explicit
period described above. Existing Event admission deduplicates stable occurrence
identities across receipt hints, reconnects and daemon restarts.

`deployment-failed` requires terminal `state:failed`. Its structural payload
contains Environment, receipt and TargetLink identity, receipt revision,
`observedAt` from the receipt's settlement time, operation, failure phase and
failure code. The phase and code come from the exact receipt Artifact revision;
older receipts without failure detail carry explicit nulls. Unavailable or
malformed content leaves observation unavailable until the next receipt hint or
reconnect. The CLI's existing `deployments.receipts.get` opens a failed receipt
once through its private receipt opener and returns only a nullable structural
`failureSummary`: phase, code and optional required fact or remedy. The Event
producer consumes that summary; it does not read internal Artifacts through the
public Artifact Actions. Other receipt states remain metadata reads.
Private titles, URLs, logs, commands, credentials and Artifact bodies
are never copied into Event payloads. `rollback-completed` requires a rollback
receipt settled successfully and reads only receipt metadata; cleanup or an
attempted restore within a failed deployment does not imply a completed rollback.

The other receipt Events also read only metadata: deployment success requires
a non-teardown operation and state `succeeded`; promotion completion requires `promote`
and `succeeded`. Cancellation and unknown outcome use their recorded receipt
states for any operation. `running_unverified` is not success. Each Event keeps
the receipt's settled time and existing occurrence identity; metadata refreshes
do not manufacture another transition.

The current-source receipt lease also exposes `facts` from the already-opened
private receipt: a captured failure code/phase, selected commit subject and
revision, recorded incumbent rollback target, masked stage-log excerpts, and
step-to-operation log references and sink-recorded step ranges. Its typed restoration
consequence reconciles the recorded failure with all captured member outcomes:
a restore-phase failure cannot claim restoration succeeded, and a restored version
without verified health remains explicitly unverified. The receipt banner and
recovery choice consume that same consequence. Historical evidence
needs no additional request. In 0.3 development, the receipt hook also joins the
Environment's runtime pointer with its shared retained-history page. That page
opens visible receipt contents in one Account batch, projecting revision and
recorded failure into each attempt's title. Own-server Compose deploys publish
their image step (building when something is built, otherwise acquisition),
observed container creation and startup, and health verification through the
private receipt's existing step list.
History and Overview consume the receipt step list. The receipt projection
derives the previous retained version, retained predecessor count and rollback choice from
that same page, using the selection shared with native release retention. The
retention setting is capacity, not an observed count. A rollback choice cannot
be the serving receipt or another receipt of its revision. Pending, failed and
incomplete history never claim an absent predecessor or a zero count. Explicit
backup restoration remains a separate recovery intent and can restore data
while its recorded code version already serves. A log reference supplies exact operands
for the existing `deployments.logs.read` build/stage owner; its scope is the
operation file; `facts.stageLogs` and each matching `facts.steps[].stageLogs`
carry the recorded `ref`, byte `range` and exact read operands. Missing legacy evidence
remains unknown. A receipt id is not a fabricated deployment sequence number.

The existing `deployments.logs.read` build arm pages that masked operation file
using the receipt's exact Environment, deployment, target link, Machine and
installation tuple, plus the native source-bound cursor. It reuses the native
log page window and can reopen retained output after a daemon restart. For
present-user reads with that exact placement, Home's execution authorization
supplies the current carrier installation public key. The UI binds any requester
envelope to that admitted installation and uses the existing opened-content key
pin when present. The same authorization serves native page reads and follow.

The sink's `beginStep({stepId})` records the association in the same protected receipt's
`ownServer.stageLogs[].steps`, closing the preceding byte range before any new
phase output. Writers pass only the actual step id; they do not calculate ranges.
`ref` selects that step's masked bytes, with no operation-wide fallback for an
unknown or legacy ref. A null range end extends to the retained file's current
end; it is not a step lifecycle or success claim. Omit `tail` to page from the
start using the returned cursor, or pass `tail:true` for the latest native window.
Find, Failed-only and download remain consumer presentation over these facts.

Build follow attaches to the existing native logs/Resource substrate with
`{hostRead:'deployments.logs',input:{...exactBuildRead,ref,tail:true},sourceRevision}`,
using the revision from an admitted page. The original `deployments.logs.read`
Action still admits the read; Resource continuation carries the same exact
input and Account lifetime. The sink pushes changed nonempty appends only,
and appends for another step do not wake a selected-step watch. Last-consumer
release or abort disposes it. Native source changes retire continuation;
ordinary unavailability can retain the existing last-good page. No second
log file/store, reader, polling loop or timer is introduced. Agents see only
the already-masked sink bytes, including retained output after restart.

In the 0.3 development source, receipt history carries the Environment's existing
Artifact audience. The server's publication admission applies that audience's
grants in the receipt Artifact's create or refresh transaction. The writer then
prepares its admitted recipients through the canonical mode-aware Artifact codec;
it does not read the Environment's grants under candidate authority or select a
second audience. This gives the audience read access, while the
Environment's owning Account or Team retains admin access. A Machine Use deployer
reads earlier receipts as themselves when preparing a stored-definition redeploy;
this does not grant definition management or permit a non-member to read history.
An older private E2EE receipt still requires its existing key holder to share it;
a new requester cannot manufacture a missing recipient envelope. The one exception
is each target link's active receipt, which a keyholder's committed audience change
delivers (see the effective Source audience below).

For a signed native root in 0.3 development, mint admits one finite Deploy
preparation. Candidate publication inside it retains that admission after a
requester withdrawal or Source revision edit. It remains scoped to the root's
derived receipt/Environment content identities, Environment and Source, content
kinds and exact route input. Receipt admission or a controller change ends this
preparation authority; a fresh root checks current requester authority again. Publication
uses the existing custody and Artifact audience readers, without a second
requester permission decision.

Home supplies optional `cancellable` based on Source deploy permission and the
receipt transition rule. Already requested cancellations and settled receipts
are excluded. For a native Deploy, the opened receipt and the controller's
Cancel admission use the same signed activation step. Once activation starts,
the opened receipt reports `cancellable: false` and an online Cancel is refused
with `deployment_cancel_too_late`. An older response without the field leaves
cancellability unknown. The preview-only projections omit `cancellable`.
The existing `deployments.cancel` Action takes the exact receipt revision and
retains mutation admission. It stops future deploy stages; a Machine Service's
desired-stop control is a different operation and is not a deploy-cancel alias.
In development, the cancel request records `outcome_unknown` while a finite
child is active. The captured own-server controller settles `cancelled` after
that child returns a known outcome and before any later stage starts. This
settlement is when After Deploy can run. An uncertain child leaves the
cancellation pending as `outcome_unknown` and preserves the last uniform
deployment. Cancellation does not assert container removal. If the accepted
controller Machine goes offline while a Receipt is active, Home settles that
Receipt as `outcome_unknown` and publishes the update to observers. If that
controller comes back while it is still carrying out the same own-server Receipt,
its next write returns the Receipt to `running` and its real result settles it.
Home refuses this after a Stop, while other work is in progress, or once a newer
Receipt exists for the target. A controller process that restarted does not resume.

When the controller loses its connection to a native child during preparation,
the receipt names the source or build step if the same receipt revision still
shows activation has not begun and no earlier rollout step changed what was
serving. The running version keeps serving, and the person can deploy again.
If activation may have begun, the receipt follows the same outcome-unknown
settlement and take-up described above.

In development, preparation or admission for a different native request
reconciles an unfinished receipt on its captured controller installation for the
same requester. A retry of that receipt intent leaves its revision to the original
operation or its observer. The
existing operation owner decides whether work remains live. A missing or succeeded
operation settles as `outcome_unknown`; a retained failed or cancelled
operation settles in that state. For an unknown outcome without an existing failure,
the signed receipt writer atomically records `deployment_activation_not_observed`
in the existing private failure schema with phase `observe`, preserving the remaining
content and active deployment. The UI explains that interruption prevented confirmation.
A fresh signed root for the same requester and captured controller can perform this
terminal settlement, including its existing receipt Artifact update, but cannot stage,
activate or replace that Artifact. Receipt reads remain reads, and recovery never
replays interrupted native work.

Native failure/settlement writers snapshot only the existing already-masked
stage-output sink into the same protected receipt Artifact. The excerpt reuses
the native log owner's diagnostic-page byte budget, preserves a truncation
indicator and does not copy raw exception text. It is not a second log store;
the retained operation file and its existing reader remain authoritative.
Git export captures the subject of the selected immutable object, forwards it
with the same source custody and presents it in review/receipt metadata. The
subject does not participate in approval or native-effect equality.

Provider URLs retain their receipt observation time; receipt member health is
historical evidence, not a live health verdict. Own-server public hostnames,
TLS and current health still belong to Domain/P50 owners. The receipt does not
infer a public URL from a Machine address. Review's recreate-with-incumbent
`stopThenStart` class and configured rollback retention are owner facts, not
estimated downtime, start-first readiness, kept count or measured disk usage.
Total kept-rollback bytes and free space have no receipt measurement producer.

In 0.3 development, the Deployments rail and All deployments request the
Account inventory with `includeDeleted: true`. This includes Projects whose
Environments have all been removed, so their removal receipts remain reachable.
The list continues to apply the existing Environment disclosure rules.

Move to Team uses that same development-source list with
`projectSourceId` and `includeDeleted: true` to enumerate retained as well as live
Environments. The flag is preserved on every page; omission remains live-only.
The existing Source admission and header projection still decide disclosure,
and the cursor also binds this selection. The GET adapter accepts only the exact
string `true`. This is an unreleased, coordinated change to the closed deployment
V1 input, not a persisted-format change: an older strict development server must
refuse the operand rather than silently return an incomplete live-only inventory.
Move must not fall back to that incomplete inventory.

In 0.3 development, Source deletion uniformly sets `ProjectSource.deletedAt`.
The Source disappears from lists, pickers and ordinary Source reads. Environments
already created from it keep deploying under their existing authorization, by
the owner's Option B decision. Deletion refuses new Environment creates, template
instantiations, Publish operations and Source-pinned deploys; new Environment
creation returns `deployment_unavailable`. Existing Environment and deployment
history keeps the Source identity and display name,
including deleted Environments and preview repository references. History reads
use the same Source access owner with deleted records included; deletion grants
no additional access. No history is cascade-deleted. A fresh Source may reuse the
deleted Source's name or repository with a new ID and create request key.
The delete acknowledgement retains its existing `{ ok: true, sourceId, revision }`
shape, so older CLI readers continue to accept it.

Its Environment GET opts into `includeRetainedTargetLinkCleanup: true`. Only
that read returns `retainedTargetLinkCleanupCompleteIds`, including an empty
array when no retained link is proven clean. Omission is unavailable evidence,
not an empty cleanup set. The server derives this fact from the existing signed
teardown owner after ordinary Source admission; the client does not
classify cleanup from deletion flags or receipt state. Ordinary GETs omit
cleanup reads.

Before updating the Source owner, Move uses the existing Artifact grant writer
for deployment defaults and every Environment's document, all of its target link
documents, all receipts with content, and all non-deleted Domains. This includes
removed Environments so their pages and release history remain readable. An
unavailable document stops the move with a document-specific reason.
Move also prepares access to the computers those deployments use, including a
configured telemetry computer. The grant writer prepares the content key and any
separate private-provenance key for encrypted recipients. The Home checks those
keys against current recipient bindings. Team members with unencrypted Accounts
keep their existing access to unencrypted documents and cannot open encrypted
ones. A failed continuity check returns HTTP 409 with the current Source and a
reason for computers, documents or saved secrets. The canonical approval-scope
resolver follows the preview’s admitted template relationship. Its repository
identity must equal the Source’s identity. Preview children therefore consume the template's live approval
preferences rather than copying a waiver or inferring identity from PR content.

Used-secret copying likewise consumes the existing create owner's recipient
census and envelope-repair acknowledgement. A created resource can be known
while recipient preparation remains pending; Move retains that exact copy's
reference/revision and stops before binding changes or Source transfer. Known
Artifact, binding, token and trigger acknowledgements are also returned as
resource effects on a partial or unknown outcome. These are invocation results,
not a persisted transfer ledger or permission to replay an uncertain write.

Generated child inputs retain their already-known scope operands in the host's
reviewed-child plan. The canonical scope reader folds an exact Environment's
Require policy into the parent before any effect, even when the parent is
waived. Future Secret and Artifact operands remain deferred. The existing child
issuer binds the eventual concrete input to those known operands; it does not
re-evaluate permission at each step. Default Move review uses the same prepared
inventory preview, and its per-Action/per-surface waiver remains configurable.

Known scoped-child operand condition: a scoped child with neither input nor
scopeInput inherits its parent's scope. Current operand-less producers target a
not-yet-existing resource or the parent's own scope. A producer adding a scoped
child over another existing resource must declare its known scope operand;
that producer owns the deciding pre-effect Require test. This condition adds no
runtime check or second approval.

The existing Account token Action family passes its captured Account request and
lifetime to the token transport owner. Focusing another Home does not retarget a
Move's token renewal; a retired captured Account does not fall back to the active
one. Direct active-Account callers use that same transport owner without the
private Action context. An uncertain issued write still returns outcome unknown.

CLI and UI forward deploy, rollback, promote and teardown as the original
Action to the currently admitted destination controller, before receipt
reservation. Home Machine authorization covers only their declared native
preparation/storage phases; it grants no generic Artifact update or grant write.
UI create/edit also reaches the receiving daemon's existing content-preparation
owner instead of writing records around that normalizer. Server deployment
transactions remain storage/admission/CAS owners, not native effect executors.
The UI target-link Action accepts target intent without content references;
its admitted invocation creates the empty link Artifact through the captured
Account and prepares the existing Team audience before storage. Compact rollback
selects an Environment and retained Deployment receipt; the receiving daemon's
native preparation derives current placement and a fresh candidate, preserving
retained source/images without copying the old review or observed outcomes.
Finite child admission preserves Home's lower admitted authority ceiling even
when the signed root credential permits present-user authority. Rollout receipts
preserve typed transport failure codes without copying private exception text.
In 0.3 development source, a known failed rollout also returns its Home,
Environment, target-link and receipt identity with the recorded failure phase.
Approval settlement retains this strict payload only when it matches the request.
When Compose starts a first candidate and then refuses activation under
rollback-all, its Machine uses the pre-activation inventory and source custody
to remove the candidate's containers and release directory. The receipt records
the cleanup result. On a removal refusal, the action carries the cleanup cause
alongside the activation failure, and the protected stage log retains the reason.
Both Actions still accept prepared callers, and storage accepts only prepared
content references. Content preparation does not invoke a separate Artifact
Action or ask for a second child confirmation.
Controller preparation reports changed Source revisions or reviewed native
inputs as `deployment_conflict`, substituted Source or candidate identity as
`target_mismatch`, and malformed compact replay or missing required review basis
as `invalid_parameters`. The factory uses the canonical `RpcError` to preserve
its refusal reason across RPC. Candidate preparation opens the Environment body once;
current-owner metadata is still checked at the Team Artifact-sharing boundary
before receipt admission, preserving disclosure protection. The server
transaction owns the actual Environment and target-link revision CAS.

The development-source review projector reports `downtime: 'stopThenStart'`
only when a recreate deploy replaces a serving receipt, without estimating a
duration. `rollbackStorage.keepPreviousDeployments` reports the Environment's
configured retention policy, not an observed kept count, retained bytes or free
disk space. Secret names come from the opened client-side binding content,
never server-visible metadata; values and resource references stay out of the
review. Start-first, Domain/TLS and disk measurements need their real producers
before those facts can be reported. These are typed review facts, not a claim
that every UI row or the composed native journey is verified.

Promotion selects a successful source receipt by identity and uses its captured
source bytes. Source Environment edits and receipt metadata revisions leave that
source pinned. A Production handoff requires a non-production source and a
Production destination in the same App, Deploy rights on both Environments, and
destination/link/content CAS. Legacy promotion that edits a non-production
destination definition requires Manage there.
Initial review pins the source archive custody. An admitted build may adopt the
same image identities into the destination receipt's archive location; subsequent
children consume that receipt's custody rather than comparing its new location
with the source's. Source, image, destination-content and placement comparisons
remain unchanged.
In 0.3 development source, UI, CLI and agent callers can send a compact
`deployments.promote` request with `environmentId` (destination),
`sourceEnvironmentId`, `sourceDeploymentId`, explicit `artifact: 'image' | 'rebuild'`
and an optional `requestKey`. The receiving destination controller uses the same
Action preparation and review path as Deploy. The promotion owner derives the
candidate from the selected receipt, preserves destination configuration and
publishes both reviewed content references before approval. Storage and approved
replay still require the prepared input; replay cannot regenerate candidates.
Home projects the compact Promote source Environment and receipt into the closed
native admission, admits their provenance at mint, and retains those operands in
the signed binding. Preparation reads consume that same admitted scope through
the existing ActionSpec transports.
In 0.3 development source, the non-production Environment and its Receipt both
offer this Production handoff. The Environment opens it for the serving Receipt.
If the App lacks a Production Environment, the picker can lead to the existing
creation flow. The native Action runs the source Receipt's recorded images with
the destination's configuration. Repository releases use the recorded commit and
Compose path. Folder releases also require a verified local copy of the captured
Compose manifest and files on the destination installation. A missing capture or
image produces a typed refusal. An explicit rebuild on an own server builds from
the selected Receipt’s captured source. Platform targets refuse an explicit
rebuild and continue to offer their provider’s Promote action.
The review names the receiving Environment and the selected Receipt's version. For platform
receipts, the chooser shows the effect declared by the target's Promote Action,
and review names the provider target. A platform Rollback review shows which
provider deployment will serve and keeps its data.
Compact requests require the corresponding protocol and controller reload;
older controllers continue to require prepared references and reject this new input.
Pending supersession retains its source intent and request/operation identity,
not another reviewed-link revision. New pending writes use the strict current
shape; retained plain and opened encrypted intent drop obsolete top-level fields
at the existing reader. Encrypted TAKE still compares the exact original
ciphertext, and signed pending requester/Home/controller correspondence remains
required. Cold recovery opens that same intent and candidate before restoring
the captured operation. It forwards the original Environment and target-link
revisions to server admission, whose CAS decides whether they are still current.

In 0.3 development source, own-server Deploy accepts `onFailure: 'rollbackAll' |
'keepPartial'` before candidate preparation. Omission retains `rollbackAll`.
The prepared receipt and native approval review carry that selected policy;
pending supersession captures it and resume uses the captured value. An approval
does not edit the already prepared policy. Platform targets refuse an explicit
`onFailure` with `unsupported_action`; omitting it preserves their provider-owned
deployment behavior.

The existing Environment update Action also accepts partial
`patch.ownServer` operands for `rollout` (`recreate` or `startFirst`) and
`autoRestorePreviousRelease`, plus `patch.retainPreviousDeployments` (a
nonnegative safe integer). Preparation patches the existing private Environment
content and preserves omitted settings. An unchanged patch does not write an
Artifact; a changed patch uses the existing signed content-publication path.

In the same 0.3 development Action, `patch.ownServer.serviceExports` replaces the
declared exports with an explicit private endpoint list: each entry names its
key, Compose service, container port and scheme. A private-network entry uses
`exposure: 'privateNetwork'` with the selected exact network. An Iroh entry uses
`exposure: 'loopback'` and `transport: { kind: 'iroh' }`, without `privateNetwork`.
The same transport may also accompany an exact `privateNetwork` export; that
export publishes both the selected network address and a literal loopback TCP
address. `via: 'auto'` prefers the shared observed network publication, then
falls back to Iroh. Explicit `privateNetwork` retains the exact-network choice
for a network export. The receipt records the chosen route and network identity.
An empty list clears the declarations. This operand cannot author public exports
or loopback exports without the Iroh transport; existing declarations remain readable.
`patch.definition` accepts the same authored definitions as Create, except a
catalog app: `from: 'compose'` or `'image'` for a stored definition, whose digest
and content revision the native source owner derives, `from: 'repository'` (ref and
one build strategy) and `from: 'folder'`. It changes a definition of the same kind
and never converts one kind of source into another.
Both operands stay in the private invocation and Account Artifact; Home receives
the prepared content reference. Signed private authoring publishes its invocation's
Artifact even when the selected content is unchanged. Neither an export
declaration nor a source save opens a firewall rule or deploys the change.

The 0.3 development `deployments.environments.moveToRepository` preview reviews
the stored Compose document and public supporting files at a selected admitted
workspace. A Source without a repository can preview an explicit repository
selector. Create previews include the initial README for a new Git checkout;
an existing committed checkout instead supplies its immutable file before-images
through the shared SCM file reviewer. A cold preview can reopen an existing PR
reference: an open PR stays pending, while a merged PR reviews the actual merged
commit's Compose document and public supporting files against the current stored
definition. Preview leaves the Source, Environment and hosted repository unchanged.
Captured continuations switch through the existing reviewed Environment update;
changed merged bytes or a changed stored definition require explicit acceptance
of that comparison. Repository creation, Source attachment and cold apply remain
under implementation; the owner-level continuation checks do not establish those
publication flows or a loaded native journey.

Move runs on the Machine that holds the selected checkout. After Home admits the
root once, every repository effect of preview, apply and the merge continuation
(status, file reads, worktree, file writes, commit, push, pull request, fetch)
runs through that Machine's own SCM and filesystem owners. Those owners are
narrowed to exactly the admitted checkout root (`createAdmittedCheckoutRepositoryFiles`),
so a path that leaves it through `..`, a symlink or a sibling checkout is refused.
Only the Environment switch returns to Home, as the reviewed Environment update.
A Move into a checkout on another Account's Machine is not supported: it is refused
as `checkout_owner_required` before any repository effect. Template instantiation
into a repository pull request uses the same scope.

The Iroh export contract is development-only. Activation requires one effective loopback
TCP publication for the exported container port, bound to a literal loopback
address with an actual host port. Host networking cannot establish that mapping.
`resolvePrivateServiceExportAdmissionForHost` selects the active member,
installation and current managed-service occurrence and derives the exact
`TcpTunnelServiceExportBindingV1`, including its generation and loopback destination.
The applied service owner derives the export generation from the deployment and
its exact native container identity. Re-observing those same containers after a
daemon restart preserves the binding. Replacing the containers changes it, even
when the deployment receipt is the same.
Home receives only the exact allowed port and a SHA-256 commitment to that binding
with A's random 256-bit nonce; Compose service names, export keys and the nonce
travel to B only in the encrypted Iroh tunnel open. Machine service rows and
metadata also remain encrypted from Home for E2EE Accounts. Home admits the
requester's access to both Machines when issuing the TCP grant;
the destination daemon runs that same occurrence selector against the declarations
retained on its applied Environment service and compares the resulting binding at
tunnel open. B does not fetch a newer saved Environment or use requester credentials.
A supplied port or membership alone does not authorize a connection.
The transport uses the existing Machine Iroh carrier and TCP framing. The stream
upgrade attaches the export tunnel and clears the pending stream deadline before
the first application connection. Iroh's own
relay fallback remains within that carrier; the user-socket server relay is not
a Machine service-forward fallback. The consuming service owns its local Node
loopback listener and disposes it with retained service custody. Ordinary API
reconnect leaves the Iroh carrier running. If a publisher daemon restart closes
the carrier, the next app connection acquires a new carrier and grant for the
unchanged applied export through the same listener and injected address.
Concurrent connections share that acquisition. Export withdrawal ends the
listener and its open streams. Cold consumer recovery rebinds the address
recorded in the receipt. A port conflict is visible and requires retry or
redeployment rather than silently changing a running container's environment.

In unreleased 0.3, Iroh references and host telemetry on native Linux Docker
use a pinned TCP relay on the admitted consumer network. The Compose lifecycle
prepares that network before it materializes runtime bindings. The consumer
dials the relay's Docker DNS alias. The relay accepts the inspected consumer
subnet except for the bridge gateway address, which Docker can use as the
source for traffic from another bridge. It connects to a route-specific Unix
socket in a daemon-owned directory.
The Caddy upstream for a host-backed telemetry Domain uses the same relay
on Caddy's selected network. These connections require no host TCP publication
or host INPUT allowance.
A same-Machine private share from another Environment instead attaches its
consuming Compose service to the source container's existing Docker network and
uses that container's native DNS name and container port. This `local` route
bypasses the host publication and host INPUT chain, so a normal default-deny
host firewall needs no exception. The native owner requires the same Docker
engine and retains each consumer's existing network membership. Separate host
and port bindings use the same selected source address. Same-Environment
references use Compose service DNS; host-network and build consumers retain
the original host endpoint.
Compose owns consumer network creation through its zero-replica projection.
The relay requires the local Linux engine and a common bridge network with
an IPv4 subnet and gateway in IPAM. Docker Desktop, remote engines, unavailable relay images and
unsupported network facts produce typed failures. Rootless operation is
unverified. Local source attachment requires a user-defined bridge with Docker
DNS on the same engine.
Receipt reference addresses retain `route.kind: 'iroh'`, the acquisition's
observed direct/relay/unknown path, and the relay alias and network ID for
container consumers. Cold Iroh recovery and installed Caddy route recovery
reacquire their recorded aliases. Local container receipts retain
`route.kind: 'local'` and the source network ID. Docker preserves those
attachments across daemon restarts. Redeploy older development workloads to
replace embedded gateway addresses. Reapply existing host-backed telemetry
Domains to replace their gateway upstreams.
Admission, destination connection and carrier failures use existing deployment
recovery and service diagnostics. A later successful new connection clears a
destination failure; an older connection's traffic does not prove recovery.
Accepting a declaration does not prove connectivity; managed two-Machine and
platform validation remain separate from these source contracts.

The unreleased 0.3 Environment Settings surface places Private sharing after
Servers & build. The editor reviews the selected service, container port, route,
and host port before calling that same update Action. Happier network publishes
TCP on `127.0.0.1` and declares the Iroh export. When the host port is unset, Docker
assigns it at deployment and Machine Services reports the bound endpoint to the
Iroh service resolver. A joined network requires a current network observation,
an address on that network, and a host port. When Happier's firewall is on, its
permit for that port is installed before the service starts; a share never turns
the firewall on.

The editor authors a stored definition for one native Machine. Connect opens
Private sharing when the source needs an export and writes an `auto` reference
to the chosen consuming Environment. Deploy the source to apply the publication
and deploy the consumer to materialize its reference. To withdraw an export,
update `serviceExports` to exclude it, then deploy the source to apply the revised
declarations. The target daemon checks those applied declarations on the next
tunnel open.

An explicit deployment supplies its exact private workload binding to the
existing Machine firewall transition, which changes nothing while Happier's
firewall is off. The native writer retains the applied
Environment declarations in the root-owned `rules.nft`; replacing one
Environment's bindings preserves the others. Network and Domain transitions
read and preserve that same applied policy through the existing writer, without
a separate Machine desired-state record. Private sharing does not create public
sharing or copy database credentials.

Removing a Domain or tearing down an app that shares privately calls the same
transition through `withdrawFirewallPermitForHost`. Caddy's listener derives from
the addresses it still serves, so 80 and 443 close with the last public address and
the private listener with the last private one. The removal is already done when the
firewall is asked: a refused or failed change is returned beside it as the cleanup
warning `firewall_permit_removal_failed`.

Deployment approval observation uses the existing `approval.request.get` result's
optional `deploymentReceipt` projection. An open request reports
`waiting-for-approval`; Approve and Deny use the existing approval decision
Action. No Deployment row is reserved before approval. After admission the
projection carries the existing accepted receipt result, which can be either
pending Action-operation custody or an admitted Deployment identity.

The 0.3 development receipt-list query accepts `state`, `actorAccountId` and
`operation`. These selectors intersect at the server query before paging, and
the read controller keeps different selections as separate demands. Actor means
the receipt's requesting Account; it does not infer an agent or automation
category. Empty matches remain an empty selected page.

Environment reads expose an optional `controller: { machineId, state }` fact.
Its states are `available`, `paused` (jobs and alerts pause), and `unknown` when
presence is unavailable. The server reads only the Environment's recorded
controller and uses the existing Machine presence decision. The exported
projector also accepts existing pushed Machine presence; it adds no polling
or new timer.

Opened native receipts expose `cancellationConsequence` to person and agent
readers. An observed stopped incumbent reports `service-down-until-rollback`;
older activation-phase evidence reports the qualified
`may-leave-service-down-until-rollback`. Native stop/start observations update
the existing private receipt writer. This is consequence presentation, not
another cancellation or authorization path.
If cancellation wins before that observation is published, the last receipt can
retain only the qualified activation warning, or no consequence during a backup
restore phase. Existing native recovery and the person's rollback remain the
recovery paths; this read projection does not make publication durable across
cancellation.

The host's existing secret acquisition refuses unavailable or empty bound
application secrets and unsatisfied required secret declarations from the exact
Source's `.happier/project.json`. It returns `secret_missing` with the strict
value-free details `{ deployable: false, missingRequiredSecretNames: string[] }`.
No native review is fabricated when missing secrets prevent Compose rendering;
the existing refusal presenter consumes these names. Optional declarations and
configuration requirements do not become required secret bindings.

Aggregate success signs the current target-link revision; the native owner still
requires final version evidence for every installation, without echoing that
membership back as a separate server proof. The pending observer consumes one
filtered in-progress receipt fact after a relevant pushed change or reconnect;
it does not page settled receipt history to decide whether the slot is busy.

New deploys and preparation use current requester/Source admission. An accepted
job instead retains its captured controller, builder and installations after
the requester leaves a Team or rotates their sign-in token. Its child-currentness owner makes one relational
job-existence lookup, checking the receipt/operation binding and live link/member
facts without another requester or Team permission evaluation. Workflow continuations
also require their admitted Run to remain active; they do not re-admit the requester
or publisher against the Source. Cancellation,
detach, removed membership and a foreign controller still refuse. Transport
authentication retains installation identity; new secret/codec acquisitions
retain their own data-access boundary. Signed receipt writes reuse the existing
installed-Machine Source boundary rather than requiring the original deployer
to remain a Team member. This changes neither new-deploy admission nor approval
defaults and adds no mid-operation revocation watcher.

The development-source final-disposition Actions are
`deployments.targets.unlink` and `deployments.environments.delete`. Both use
Environment-scoped policy and irreversible consequence review; Agent callers
require approval by default. A resource-free configured association can be
removed directly. For an own-server link with no predecessor or active
deployment, a sole settled deploy that failed before recording its start is
resource-free. The disposition owner still checks pending work and live Domains
during admission. An owned or active association requires a current, complete,
settled teardown receipt, including its selected retention choices, or explicit
`detachKeepRunning`. Queued/running receipts and pending deployment intent
must settle through their existing owners first. An `outcome_unknown` receipt
does not occupy the effecting slot or retain former-builder grants/references.
Its unknown outcome remains disclosed by the retained receipt reader, including
after explicit detach; it is not proof that the workload was cleaned up.
A successful partial teardown
does not prove an entire link was cleaned up.

Delete, unlink and explicit detach use ReadCommitted transactions. Their shared
disposition owner locks the exact Environment before admission and revision
checks, then atomically changes its records and publishes to the Account.
Unrelated Account cursor publication can complete during this work without
invalidating a transaction-wide Serializable snapshot. Competing Environment
writers still serialize on the existing Environment row lock; revision and
teardown-proof refusals remain owned by disposition. This does not add retries.

The canonical signed transition writer retains the admitted `teardownProof` on
the receipt. Final disposition validates that proof against the current custody
and resource revision; private receipt Artifact content is not server authority.
Historical receipts without that captured proof cannot establish complete
cleanup. The additive receipt-proof migration must be deployed before the new
server source is loaded against a retained database.

After a successful unlink/delete, the same cleanup reader recognizes the one
additional disposition revision on the retained link. The explicit receipt
check used to authorize disposition still requires the pre-disposition revision;
an arbitrary later revision does not inherit cleanup proof.

Settlement and final disposition share `readDeploymentTeardownSubjectsInTx`:
own-server members, a plugin's scalar placement, or its receipt-captured
controller for account-placed resources. An admitted own-server successor
inherits overlapping installation custody along the existing target lineage;
unlinking its predecessor does not tear down the successor's workload. A plugin
on the same Machine does not inherit that custody.

Unlink/delete change Happier records, future Automation admission and secret
grant custody. Those Actions do not touch volumes. Native teardown retains its
separate resource-disposition contract: only a prepared native inventory can
name selected owned data deletion. There is no direct per-volume input on the
record-disposition Actions. Detached link, member and receipt records remain
available to history and Machine-reference disclosure. Detach ends management
and alerts for the removed runtime or Environment; already-running processes
can retain decrypted secret bytes, so upstream rotation is needed to invalidate
those bytes. The UI logic hook exposes these consequences and observes the
existing pushed receipt reader without polling or automatically retrying a
disposition when a receipt settles. Rendered review composition and native
inventory preparation remain separate integration work.

The Variables editor's `useEnvironmentSavedSecretBindings` composes the existing
Saved Secret catalog's `secrets.create` Action with
`useEnvironmentSecretBindingsEditor`. It creates private Saved Secrets only for
secret-classified bulk rows and gives the editor exact references and revision
1; plain rows remain values. It requests catalog metadata without decrypted
material. The controlled draft's existing parent remains the sole caller of
`deployments.bindings.set`. Destination validation uses the editor's own rules
before creating resources. If a later creation fails, completed references are
returned for explicit reuse; no bindings are partially applied, no created
Secret is silently deleted, and no creation is automatically retried. Scope
retirement or cancellation releases the existing Action continuation and
prevents a late result from binding into another draft. These are development
hook contracts; the rendered Bulk edit and consequence-review flows are owned
by the Environment page composition.

In the development UI, Variables opens the existing `SharedSavedSecretValueItem`
for a saved-secret row. Opening it reads metadata only; its confirmed
`secrets.shared.reveal` Action owns material acquisition and transient display.
Overview and Variables retain withdrawn bindings with the catalog's typed reason
and a link to Saved Secrets for recovery. Rotation also opens Saved Secrets.
The Variables links to Machine Services and API tokens reach their existing
control and grant editors. Machine service Stop uses `machines.services.control`
through the UI executor's captured Machine RPC adapter.

Ordinary Environment creation uses the same Action's one-shot preparation before
review. Clients submit repository, Compose or image intent to the same create
Action's authored `mode:'preview'` through the existing Action front door.
That returns the protected prepared CreateInput and review-only creation-default
provenance; consumers review values from that response and pass its exact prepared
input to the existing front-door `prepare` method, retaining its run-only
invocation. The receiving daemon
admits the actual Source owner/revision, opens that Source's private defaults,
and uses the one resolver: explicit > shared Project > owning Account > built-in.
Team Projects never consult the invoking person's Account preferences. An
own-server intent without its first runtime has no runtime-derived Machine
default; it does not become a platform target or borrow the controller as a
runtime. Unresolved controller selection refuses before content is written.
Running the reviewed invocation reuses its exact Artifact references and values;
it never reruns defaults or recreates content, including on approval replay.
The same create Action's authored `mode:'preview'` is the transport behind that
preparation, not a second creation Action or a live inheritance relationship.
Its Artifact writes occur only for an explicit Review/preparation intent, never
on mount or for inert initial prefill.

Development-source Duplicate uses this same create Action with explicit
`copyFrom` source revision and choices. Preparation admits source read and
destination Source management, resolves explicit choices before creation defaults,
and presents a redacted copy diff. If the readable source changes before root
admission, Create refuses with `source_changed`; refresh the review and retry.
An unreadable or deleted source remains an authorization refusal.
The stored create retains source identity,
revision and an opaque host-produced copy-intent commitment, not private choices
or plaintext content. Prepared and stored copies require that commitment; ordinary
creation needs none. The existing create request-key owner compares this reviewed
intent without newly allocated Artifact identities: an equivalent retry returns
the recorded Environment, while changed source revision, choices or resolved
configuration conflict. E2EE equality uses the requester's Account-keyed commitment;
Plain Accounts use a keyless canonical digest. Neither branch creates another
result store or changes the existing request-key retention. The creation owner marks
a newly allocated copy with `replayed: false` and an existing matching allocation
with `replayed: true`. A copy with managed-data provisioning requires explicit
`false` before any binding or provider child. An existing allocation or an absent
fact returns the acknowledged Environment with inspection/configuration recovery
and no provisioning. If the Home omits the fact, align Home and client versions
for future copies and configure the acknowledged Environment through Overview.
Duplicate is never replayed to finish that Environment's data configuration.
Selected bindings use the ordinary reviewed `deployments.bindings.set` child on
the newly allocated Environment; secret references receive fresh audience/grant admission rather
than copied live grants. The generic reviewed-child HTTP carrier preserves the
original requester and create root. Running state, history, waivers, consent and
credentials are not implicitly duplicated. Missing E2EE custody returns
`client_required`; unavailable data/operational destinations return typed
unavailable results rather than silently reusing resources. A failed child leaves
the created Environment visible with acknowledged references and a safe current
continuation when available. Unattempted data choices are named for recovery;
Duplicate is never replayed to finish them.

For attached managed data, the draft defaults to Omit. Reuse requires explicit
selection of Saved Secret variable bindings and shares those connections through
the ordinary binding writer; the resource stays attached to the source Environment.
Create empty captures the target's declared `projects.provision` Action input and
an explicitly chosen credential principal. After creation, the host supplies the
new Environment coordinates, provisions the resource and attaches its returned
identity through `deployments.targets.link`. Configure fresh connections through
the existing managed-data editor before using the application. Managed PostgreSQL
restores use the original link in the original Environment. Duplicate cannot
carry them into a new Environment. Failed or ambiguous provisioning preserves known saved references and
recovery instructions without offering a blind provisioning replay. From Overview,
open Add a service or database, then Managed database. Inspect the provider's
resources and link any resource already provisioned, or explicitly create and
configure attachments that were not attempted.

For a native PostgreSQL service, Duplicate can carry a selected verified backup
in the same Project. Create saves the definition and returns the original
Environment, runtime link, receipt, snapshot and Backup Run references for
review. The person's Create on that review is the only question: the page then
reattaches the selected data services through
`deployments.templates.instantiate`, starts them through the ordinary
service-scoped Deploy Action, and prepares and confirms each Restore without a
safety backup, because the copy holds no data yet. It names each step, and a
failed step shows its reason with Retry. The person then launches the dependent
app. The review names the services whose folders or volumes start empty. When an encrypted backup credential
must reach another installation, `deployments.bindings.set` uses its existing
`copyRestoreSeal` operation. The restore owner verifies the original repository,
capture and current destination before replacing data.

Duplicate reviews the stored Compose document or the selected Compose file from
the local folder preview. Direct folder Create without a preview skips this review. It refuses writable host-path bind mounts, pinned or
external volumes, and named volumes backed by a host folder. The host-path
refusal names the service. Read-only binds are allowed. A variable in a writable
mount source produces a notice naming the service and setting because the copy
may share the folder once the setting resolves. A repository definition shows
that folders and volumes in its setup file are unchecked during review.
Ordinary Deploy still supports writable host binds.

Preview database, backup and alert selections remain unavailable at this leaf
until their domain-owned schemas and first-configuration writers are connected.

Shared Project defaults also participate in the Source authority CAS. The only
supported owner transfer is the actor's own Account Source to a Team. Before that
owner change, their stored Artifact revision must remain current,
the new owner requires durable write access, and the future
Source audience must have current recipient envelopes where encryption requires them. A failed
check returns `source_conflict` before changing the Source. Equal writes and
name-only and audience-only edits do not read dependent defaults. Artifact sharing
remains a separate operation through its existing writers. This development-source defaults
check does not complete the separate five-step workload Move to Team.

In development source, the effective Source audience also receives read-only
access to the private Artifacts held by its deployment defaults, Environments,
Links, Domains and deployment receipts. Artifact access and recipient census
derive this from the actual parent relation and Source custody; no Artifact grant
is copied. Independent Artifact grants retain their own lifetime. For E2EE
content, a keyholder must still supply current recipient envelopes before another
reader can open it; the server never creates or opens these keys. Committed
changes deliver them through the existing Artifact recipient preparation (census
plus key-envelope commit), run by the keyholding app or CLI that made the change:
a Source owner or audience edit delivers every Environment's content, all of its
target links (retained ones included), the receipt each link names as active, its
Domains and the Source's deployment defaults; an Environment Permissions Save that
changes deployers or data editors delivers that one Environment's content, links,
active receipts and Domains to the audience already present. Creating an
Environment in an existing Project delivers its content and initial links to that
audience. A native database read opens the active receipt for its approved input
basis, so a reader needs that envelope.
`packages/deployments/src/actions/contentRecipients.ts` owns these
selections. Receipt history is not listed or delivered, as described for receipt
history. Delivery is
best effort after the commit: an audience member whose envelope is missing (the
editor is not a keyholder, a read failed, or the member has no content key yet)
still gets `deployment_content_unavailable` until a later trigger delivers it.
CLI and daemon deployment reads keep recipient preparation off; an app keyholder's
ordinary content open still prepares the recipients of what it opens.

The same development-source CAS checks workload custody through the existing
Machine, Artifact and Saved Secret admission owners. Required secret uses come
from the binding writer's non-content capture and current placement, not from
delivered grant rows; build-only bindings do not fan out to runtime Machines.
Incomplete captures require preparation through the binding writer before the
owner flip. Retained content stays readable, and a retired link releases Machine
custody only when the disposition owner's current teardown proof establishes it.
The CAS neither copies secrets nor changes CI token or saved-trigger approval.

In development source, a retained Machine Services list borrows the original
requester's Account/Home change observation. Linked-identity changes use the
Protocol-owned `account/linked-identities` fact, not profile equality or a
Settings hint. A relevant access change or lost observation closes that
disclosure; reopening reads current Environment access through its existing
owner. The observation itself never grants access and adds no polling timer.

The development catalog entry `deployments.publish.prepare` is a separate
read-only step in the same Publish owner. It accepts P45's unchanged pinned app
reference and an explicit Machine installation, with either an existing Project
Source revision or `newProject: { name, owner, requestKey }`. The latter retains
the reviewed Account/Team owner without writing a Source or reading a Project
defaults layer.
The existing pinned-item reader and creation-default resolver return an inert
draft with native variable/domain declarations and explicit > Project > own
Account > built-in provenance; Team Projects skip Account preferences. Its
signed read purpose admits only that Source and its current private defaults
Artifact, not Environment creation, template apply, secret generation or native
execution. `useCatalogAppPreparation(lifetime)` is the mounted UI hook over
`prepareCatalogAppPublish`; SDK projection
uses `deployments.preparePublishCatalog` to avoid colliding with Publish itself.
This draft is not a reviewed Publish operand or a deployment approval.

Ordinary `deployments.environments.create` accepts the same `catalogApp`
definition operand as a Stored App Preset and delegates preparation and apply
to the existing template composition. Reviewed creation defaults retain their
values and provenance through apply; generation and bindings stay with their
existing owners. The first runtime Link remains optional: an explicit controller
can create the catalog Environment without selecting a runtime or inferring a
builder. Runtime variable bindings are saved as references without acquiring
credentials until a destination is linked; selected Domains require that first
runtime Link before creation. For a new repository-free Project, the Environment transaction
calls the ordinary Source creator at apply time. A later Environment refusal
rolls both records back; there is no early Project write or separate Store writer.

In 0.3 development, Deploy an app reads the selected catalog item's declared
Domains with its template pin. Configure collects the addresses before Review
and sends them as `domainBindings` to the same template preparation. Preparation
refuses a missing required address for every caller.

Environment template provenance retains each database by its Compose service when
another template is added. Data overview and detail pages read that inventory;
pre-migration backups select the database named by the saved dump source. The
Environment decoder normalizes scalar database metadata already written by the
current development producer into the same inventory. Catalog templates continue
to declare their own single database.

The existing Environment Add sheet sends `intent: 'add'` to template
instantiation. Preparation selects the first available shared suffix for the
template's services, variable bindings and private Compose resources, then
rewrites their declared references, connection exports and database/backup
metadata together. For example, adding the default PostgreSQL template twice
creates `database` and `database-2`, with separate `postgres-data` volumes and
`DB_PASSWORD` / `DB_PASSWORD_2` generated credentials. External resources remain
shared by their declared names. Omitting the Add intent preserves the existing
pinned-template replacement and upgrade behavior.

In development, generated template bindings select the pinned descriptor's `generatedSecrets[].key`;
they do not name a new Saved Secret. The shared planner refuses an undeclared
selection with `template_generator_undeclared`, naming the supplied key in the
message and `details.key`. This input refusal is distinct from catalog readiness.

The development Environment home is also checkout-independent:
`buildDeploymentEnvironmentHref({ serverId, projectSourceId, environmentId })`
opens `/deployments/[projectSourceId]` with the exact Home and Environment query
parameters. This route hosts the same `ProjectDeploymentsBody` and
`useDeploymentProject` controller as the checkout's Deployments page. Exact
detail reads do not require membership in the rail's current page and remain
available while that collection is pending, failed, or empty. Surface composition
and Store activation are separate UI integration work.

The Production row in an Environment's Settings changes `protection` both ways
through the same manager-owned update Action and Environment/content CAS as other
reversible edits. The person's press saves it without a confirmation; an Agent's
request keeps its approval. The row states the effect: while the mark is on,
anyone who may deploy to the Environment can also promote to it (otherwise that
needs Manage), and fork previews can't run on its servers. Nothing already
running changes. Save preserves the current private content reference; an equal
write publishes no change.

New own-server configurations authored by UI creation or template instantiation
use the deployment-protocol Environment initializer once: recreate rollout,
automatic previous-release restoration enabled, backup before migration enabled,
Ask me after a migration failure, and no service exports. Explicit configuration
is preserved. Reads, ordinary updates and validation of pre-authored Artifacts
do not reapply these creation defaults or rewrite private content. These defaults
describe development-source configuration; P41/P45 still own migration and
verified backup/restore execution.

Deployment Account-change publication retains its admitted Project Source id in
both durable hints and content-free socket identities. The Source-scoped read
controller consumes one hint batch per wake and refreshes each affected demanded
resource once; another Source's changes do not reread its collections. Retained
feed entries without Source routing remain conservative, and Source/Team access
changes and connection repair retain their existing revalidation path. These
development-source routing facts carry no private Artifact content or authority.

The development collection read also serves Account-wide and Machine-filtered
inventory through that same controller. Each requested page retains current
Source admission and native partial-coverage facts; it does not enumerate Projects
or drain continuation pages. Machine filtering includes retained placement roles,
so runtime inventory uses the supplied current runtime-link membership, not the
controller or builder Machine. An unreadable candidate can advance an opaque
continuation without exposing its identity. Continuations are private request
state beside the controller's page projection: subscribers receive rows,
`hasNextPage` and `hasPreviousPage`, never cursor ciphertext. Equal refreshes do
not publish, while explicit navigation spends the latest admitted token.
Environment detail opens only its own private content and batches Artifact-head
admission for retained link headers; a retained link is never a replacement for
the exact selected runtime. Receipt history uses request time and id for stable
newest-first pagination. Settled history can reuse its listed header while opening
only the receipt bodies needed to resolve member versions; live or uncertain
receipts retain the canonical fresh read. Explicit Retry can supersede a stalled
read without losing the last admitted presentation. The UI, daemon native host,
image retention and Source Move share a page decoder. It rejects a page with a
receipt from another Environment as `deployment_invalid` before any row on that
page can be opened or used.

Development collection readers preserve valid siblings when an individual stored
header or private Artifact cannot be projected. Environment and target inventories
mark that page's coverage partial; receipt history and Domain pages do the same,
retaining valid rows and continuation. Their tabs show the existing unavailable/Retry
state alongside those rows, and partial history cannot establish that no predecessor
exists. A page containing only omitted rows still advances without claiming absence.
Shared Artifact references are requested once and opened against each row's own
kind and revision. A failed collection request or Artifact batch remains a failure;
detail, mutation and in-progress receipt authority reads remain strict.

Installed Workflow deployment children retain their Run origin and installation
proof through the existing Home sender; they do not become new host invocations.
Home checks current Run publisher custody, Source deploy authority and the Environment's current
installed controller/runtime link. Run assignment alone grants no deployment
consent; the receiving executor owns exact-input approval. Issued proofs recheck
that same provenance owner; receipt writers retain revision
and placement CAS, so a legitimate receipt write does not expire its own root.
An admitted prepared receipt captures controller/builder installation identities;
later Environment edits do not invalidate its retained receipt on retry.
Admission also captures the verified
root's existing request-envelope digest in `Deployment.acceptedRequestEnvelopeDigest`.
Compact and prepared continuation requests match that digest, the native operation
and the captured controller installation in one receipt lookup. Sharing a candidate
Artifact does not authorize another receipt; a missing digest refuses continuation.
The additive column migration must be deployed before the new server writer.
Its exact prepared continuation does not move to a replacement controller;
Home still rechecks the originating
Run, Source, installation and receipt correspondence. This exception does not
authorize fresh root issuance, generic proof verification or a semantic request
without an admitted prepared-receipt correspondence. Captured identities are
not copied grants, keys or requester custody.
For a same-Account deployment leaf, the sender first obtains that Home-issued
root, then seals the requester's existing Account context to the admitted receiver
installation using the existing private carrier. The installed receiver opens
that context through its normal custody owner; Workflow origin never permits
borrowing ordinary daemon credentials. A foreign custodian still requires a
separate confidentiality decision and is not automatically given requester material.
Setup app review reads the exact candidate and selected Environment admitted by
its signed preparation purpose. The requester projection carries those documents
under that same proof, without substituting an ordinary Account bearer read.

Candidate authoring persists the actual resolved source/build intent in a receipt
Artifact before P42's secret-launch admission reads that exact id. Image discovery
and review update this invocation-owned candidate by Artifact CAS and return its
acknowledged revision; they do not substitute a throwaway admission Artifact.
Separate builders use the same producer and return the persisted reference for
the controller to reopen. Explicitly supplied and already-approved candidates
retain their existing non-rewriting review/replay behavior. Team content still
requires the Source's canonical Artifact audience: the existing Artifact grant
and recipient-key owners prepare that exact Team, not an arbitrary audience.
The shared signed-root mint binds the current Source id/revision and the exact
candidate Artifact identity. Promotion has one additional Environment-content
identity. Reminting the same invocation and Source retains these identities;
pending preparation refreshes the unadmitted head with its current CAS, while a
changed Source receives fresh identities. An encrypted native request exposes
only its Environment admission; opening it must agree with that projection and
the signed root before preparation can publish content.
The HTTP Artifact mutation rechecks that custody inside its write transaction,
under the same Environment lock as receipt admission; admitting the receipt
retires preparation writes. Replacement content must not retain foreign grant
principals, recipient keys or a live public link, even when their current readers
overlap the intended Team.

In development source, the private Environment body accepts a strict
`previewTemplate` with the repository, runtime link, fork choice, Domain naming
inputs, variable blueprints and exact template or managed-data references. The
public Environment header carries none of these private choices. This content
field is saved through `deployments.environments.update`. Its host enrolls the
declared Forge lifecycle source through the existing Workflow trigger owner.
A child request with the current template revision and no enabled enrollment
reports the missing enrollment. A stale template revision still reports a
conflict. Enrollment failure is reported alongside the successful save and can
be retried. Saving a template creates no database or child Environment.
The host preview-admission owner opens the private parent template before a fork
can create a child or acquire deployment runtime, provider or registry resources.
Forks with `forkPreviews: off` are refused. For `approveEachCommit`, the existing
preview Create is the exact-head person-approval root; Deploy executes as its
reviewed child through APPR-CHILD. No child Environment, source fetch, image build
or data preparation runs before that person approves the exact head commit.
Fork execution requires non-production placement, inherits no secrets and provisions
no data; standing Workflow approval does not substitute for the person's approval. This
uses the existing Actions and approval owner, without a new Action, store or hold,
for encrypted and plaintext Accounts alike.

Protected preview provenance has one strict schema shared by the private
Environment content reader and public read-only consumers. It carries the full
neutral repository/head identity and PR association, not an approval mode or a
copied waiver. Deployment Artifact readers first share exact Artifact id,
header/body revision, private kind and JSON-body admission; the domain reader
then parses the full body or the particular strict leaf it consumes. Opening an
Artifact does not establish a preview relationship, current head or approval.
A prepared preview child identifies its current template revision, pull request
and runtime target link. Storage derives the four preview relation ids from that
same Source-managed repository template and live link, and requires an enabled
saved admission definition. Standard Environments persist none of those four ids.
A standard data companion instead records one unique
`previewCompanionOfEnvironmentId` relation to the actual preview. Read-only
approval metadata derives its template id through that relation, so the companion
uses the template's approval scope without acquiring a second PR identity.
This storage relation does not establish current-head/fork approval. For
same-repository previews, the Workflow claimant reads current
`previewTemplate.data` for each PR occurrence. It creates
`pr-<number>` through the ordinary Environment writer, using fresh child runtime
and data links, then executes the selected data target's declared branch-create
Action with the saved parent reference. Neon declares schema-only initialization;
Supabase declares `withData: false`.
The existing link writer publishes the returned child branch identity.
Existing PR children are reused on synchronization. Production bindings, backup
settings and ingress are not copied into the child.

An own-server PostgreSQL selection records the original source backup capture
and an explicit destination backup choice. Child creation prepares the selected
template with fresh Saved Secrets and bindings. Template preparation keeps
selected database variables under that fresh template custody; saved parent
variable blueprints are retained only for other variables, for both placements.
The reviewed Create continuation
uses `deployments.backups.configure` with `initializeAndSave` to initialize and
save the explicit destination configuration under a child-owned prefix. The
repository's existing PostgreSQL service is used when its template metadata
declares the selected database and persistent-volume sites. Each repository
service serves one selection. Otherwise, ordinary Create derives one standard,
non-production companion data Environment from the pinned catalog template;
repeated selections use the existing Add composition to namespace their services,
variables and volumes. The exact PR checkout remains the sole repository Compose
source. Template preparation supplies fresh bindings and metadata without changing
repository content. The companion's catalog owns its stored Compose. The Workflow
first deploys only the child database, then runs the existing cross-Environment
restore prepare/confirm Actions. A provisioned database receives a safety backup
under the child's configuration before import. Source backup credentials stay
source-bound; the copy executes on the Machine that already holds that grant.
The app deploy runs only after verified restoration. A later PR event also checks
the original Run's immutable copy outcome before starting the app. An incomplete
copy requires review or closing and reopening the preview; synchronization does
not silently bypass it. This first native path uses one runtime Machine.
Companion database connections use ordinary private service references and fresh
child Secret references. The catalog publishes only an ephemeral loopback port;
the existing native observation and Iroh owners resolve its assigned port. After
all copies verify, the ordinary binding writer connects the main preview and the
app can deploy. Companion connections currently require native Linux Docker;
the existing container bridge refuses Docker Desktop and non-Linux hosts.
Saving template intent performs none of these effects.

The child's private content records its creation Workflow Run. On close, the
caller reads that Run's authenticated branch captures and invokes ordinary data
teardown before removing the runtime and Environment. Disabling new previews
keeps an existing lifecycle listener available for this cleanup. Native database
provision retains the exact observed PostgreSQL volume deletion operands in the
same Run. Close discovers the companion through its persisted relation and removes
it after removing the main preview so the app releases the companion's network.
The relation also makes the companion discoverable after manual preview removal.
It passes the captured operands to ordinary teardown; other volumes retain
their existing default. This is
development source behavior; real GitHub delivery and managed-provider effects
still require the composed live journey on the reloaded development stack.

The GitHub plugin's development preview publication uses the single
`github/pull-request/preview-status` Forge Action for the enrolled receipt-change
Workflow, explicit publication Workflows and visible retry. The receipt source
observes preview application Environments and admits each publication milestone
once per receipt. A committed receipt wake can publish pending during deployment.
The Account change feed and reconnect reconcile retained receipts. A successful
deployment with no attached Domain
publishes **Preview deployed** without a URL. A deployment with an attached Domain
can publish **Preview ready** once the Domain becomes active.
The native Account host opens the current child's private deployment content and
returns publication evidence through the `previewStatus` receipt projection.
GitHub binds the latest receipt identity to its exact detail and confirms the PR
identity and head before writing. After child deletion, a successful teardown
receipt can publish **Preview removed** through its retained runtime link.
For checkpointed pull, historical create and refresh events require a still-open
PR. Close and merge events remain available for cleanup.
Pending, failed and removed publications carry no URL. The contributed Action
receiver applies the template's Environment approval scope and accepts saved
review for the exact bound trigger invocation. An explicit Require still asks
for approval. Retrying publication does not redeploy, and a
publication failure leaves the ready application's URL available in PR Overview.

In development source, a managed preview template can record a database and
role on its existing data selection through the Environment Update Action.
The installed target's branch-list Action can read the exact linked parent
and return database and role names without connection strings. The child's
Save resolves a sole choice when the template omits it.
A stored name that is missing on the child prevents connection binding and
the app deployment. Supabase supplies database choices and takes the
connection role from the selected pooler's configuration. The installed
target supplies the Save id, purpose, and audience to the existing Action
review and shared secret custody.

The managed preview data-create Action retains a minimal
paired-delete projection in its existing Workflow invocation output. Neon and
Supabase branch create/delete Actions admit the normal Workflow agent surface
through their declarations, retaining their existing approval policy. Ordinary
`deployments.teardown` accepts the exact `dataCreation:{runId,invocationId}`
reference, opens it through the authenticated Workflow invocation getter, and
admits the captured Account credential reference and native delete operands once. Its
existing reviewed-child issuer then performs deletion through the declared data
Action and records success, failure or an unknown outcome in the ordinary
teardown receipt. Editing the live data link from A to B does not redirect cleanup
of A or delete B. Provider refusals retain the same canonical failure and cause in
the receipt and public Action result, including whether an effect was attempted;
an uncertain effect remains an unknown outcome. Replaying a successful teardown request reuses its existing receipt
and content Artifact without a second provider deletion. A missing or unknown
creation result cannot authorize cleanup.
Data-only cleanup has no application source revision; it retains receipt outcome
and step facts without fabricating one. These owners do not supply the remaining
SCM lifecycle producer, automatic preview setup or rendered preview surfaces.

The development Add editor submits its person-authored definition and first
own-server membership through the existing `deployments.environments.create`
Action. Its optional `firstTargetLink` contains exact private Artifact references
and nonempty installation-bound Machine membership. One approval retains both
operands; the Home creates the Environment and delegates that first link to the
normal target-link owner in one transaction. A refused first link rolls back the
Environment too, and replay does not create a second link. The separate link
Action remains available for changes to an existing Environment.

Settings and Move use the same Link Action to replace the selected own-server
runtime. A Move to disjoint Machines retains the predecessor link, its ordered
Machines and its serving receipt; selection neither stops the old workload nor
proves it drained. Failed attempts retain their native custody too. The existing
teardown and unlink owners require cleanup proof or explicit detach before
releasing that predecessor, excluding common Machines transferred to the selected
link.

In current development, a selective reduction that keeps common installations
requires `drainedDeploymentId` before dropping the removed members. It must name
the latest receipt for the exact Environment and predecessor link: a settled,
successful teardown whose signed proof names exactly the removed Machine and
installation pairs, and those installations must still be current. Selective
reduction and whole-target disposition share this proof verifier. A later
deployment attempt, including a failed attempt that
leaves the serving pointer unchanged, invalidates the older drain proof. Partial
teardown preserves the serving pointer and link revision, so its proof revision
must equal the current predecessor revision. Whole-target teardown instead clears
the pointer and advances the link revision once; its disposition owner consumes
that advanced revision before unlink or delete. A configured link with no prior
receipt and no serving pointer can still be edited without inventing a drain
receipt. An explicitly supplied `drainedDeploymentId` is always validated.
Older development servers can refuse this preparation with `deployment_conflict`;
there is no alternate Move or cleanup path.

Changing the selected runtime does not copy deployed application data. Move's
Workflow composes the existing deployment Actions for the supported source shape;
data movement requires its explicit backup/restore steps.

The public source port materializes the receipt's immutable commit through the
SCM backend's optional `exportCommit` operation and the existing manifest/blob
staging owner. Git object bytes, rather than HEAD/index/dirty workspace bytes,
supply the release. The P42 opaque execution-environment port supplies each
phase to canonical Exec; targets receive no secret-value map.

An approved target basis retains source/configuration fingerprints, current
Environment/link/installations, binding references/revisions, image pins and a
stable physical Compose project. No secret-interpolated-model digest is retained.
In 0.3 development, consuming approval binds the Account, Action and exact operands
once, with single-use consumption. Native execution does not compare that approval
with freshly rendered manifests, configuration fingerprints, tool versions or
template health policy. Backup destination opening likewise accepts a changed
trusted plugin occurrence. Environment/link revision CAS, captured input and
receipt identity, credential custody and native-generation identity still prevent
applying approved work to another target. Fingerprints retained in receipts serve
source provenance and observations rather than a second approval decision.
Its optional root/member `servicePlatforms` vector records each selected service's
effective platform from that member's native runtime model. Older records without
the vector retain their host-platform default; another member's override is never
used as that default.
The structured approval review projects that same admitted candidate's exact
commit, or stored-definition revision and digest, alongside the selected link's
serving receipt revision. A first deployment reports no replaced receipt.
Passive native review opens its Environment snapshot once and re-admits the full
snapshot before publishing review facts. A receiving deployment child admits its
signed job, installation and Home authority once. Its finite native work retains
local custody and cancellation; Docker commands do not repeat Home authority
checks. Each new server request remains subject to server admission, and each
new secret phase acquires its material through the launch-admission owner.
Review reads only its selected rollback receipt, the current link's serving
receipt, and a promotion's explicitly selected source receipt. It does not gain
receipt-history access. When a mixed fleet's repository bind uses another native
incumbent, the existing source-custody reader derives that exact receipt from the
observed mount's canonical release/restoration root. Its receiver-signed private
fact carries the receipt identity and physical-root fingerprint, not the path.
Home checks current Source/installation authority and the exact Environment/link
lineage; the native reader validates the protected manifest and rechecks the
actual mount after the awaited read. This is not a second reader or a history
fallback. Execution and retention retain their separate consumed history paths.
Source handles retain their admitted Source and installation custody rather than
reopening secret admission during nested native work. Input-free native commands
capture stage output with an empty redaction lease without materializing
application inputs; secret-bearing commands retain their phase redaction. Detached
service observations keep their generation-owned authority, not the finished
deployment invocation's lifetime.
Environment name, available ingress intent, Machine identity and delivered
variable-secret binding names travel with the native review; stored documents,
binding references and secret values do not. The current Environment read model
has no Domain hostname projection, so review does not invent one. Historical
approvals may omit these optional display facts.
In development source, a fleet Environment's Settings → Servers & build edits
the existing ingress intent through `deployments.environments.update`: Cloudflare
Tunnel or a named Caddy edge. Settings has no selected Domain hostname, checked
Cloudflare zone or complete route observation, so it leaves an unset intent
unselected and explains the explicit choice. Domain setup retains eligibility
checks; review does not invoke its effectful discovery or gain a preparation-child
port merely to choose a default. Tunnel connectors provide backup rather than
load balancing; without a private network that covers host or connector loss
only. A Caddy edge balances over the private network and remains a single point
of failure.
One native project activation produces one Environment witness per Compose
service under Local Services purpose `deployment`, with ids
`<environmentId>/<composeService>`. These witnesses have no requester or
Workspace, and the existing service owner supplies health and controls.
The development template `health` hint controls deployment readiness participation,
while each service keeps its actual Compose healthcheck and individual health report.
The MySQL 8.4 catalog App gives the image a one-minute Docker startup grace for
its socket-only initialization. The normal probe still requires the TCP listener.
Docker applies the existing steady-state probe schedule after startup.
The native owner starts the full admitted dependency graph, then waits only for
participating services; required dependency health and successful init completion
still apply. Its generation proof checks every service's image, process state and
restart count. Participating services use Docker's reported `State.Health.Status`:
healthy checks settle as healthy; a participant without a check leaves the aggregate
unverified. Observation reuses that native proof without a separate Happier check or
new polling. Excluding every service yields unverified readiness.
The same optional hint is exposed in review and captured in the receipt's
`approvedInputBasis.health`. Activation, project-readiness observation and restoration consume that
capture; an older receipt without it retains all-service participation, even when
the current template has a different hint.
After a known failed rollout, automatic recovery reads the current uniform
release pointer and restores that receipt's source, images and captured inputs.
An intervening Environment bindings edit does not re-admit the failed candidate
or substitute new bindings into the retained release.
Integration and loaded-runtime proof remain program work; these source
boundaries do not establish released availability.

The native image owner verifies saved CONFIG bytes and exact platform identity,
with manifest provenance checked separately from store-specific Docker ids.
Deploy and code rollback first look for the receipt's exact local owned image or
config identity, without opening registry credentials. Public code rollback
reactivates the selected retained release's immutable images; its fresh review
does not dispatch the builder or require new build outcomes. If an image is absent and the
current target-link/origin binding permits `pushPull`, the same activation path
pulls only the recorded platform manifest digest using P42's invocation-private
Docker configuration, disposes that configuration on every exit, and verifies
the acquired CONFIG before tagging or activation. A failed or revoked registry
use is a refusal; activation never substitutes a mutable tag or rebuild.

Registry Saved Secret bindings accept HTTPS origins and HTTP origins on Docker
loopback hosts (`localhost`, `127.0.0.0/8`, and `::1`). Binding writes and native
Docker credential preparation use the same origin policy. Existing non-loopback
HTTP bindings can still be read or removed. Native use and new or changed
bindings for those origins return `invalid_request`.
Each private Docker config lives under its daemon lifecycle lock's directory.
At startup the daemon clears abandoned registry configs after acquiring that
lock. Separate daemon scopes in the same CLI home retain their own configs.

When no eligible recorded registry variant is available, the native owner can
consume an exact receipt-owned single-platform archive. Its holder is recorded
with size and raw SHA-256, outside immutable source releases. The receiving
daemon mounts the existing finite filesystem transfer driver. The controller
coordinates references only. The receiver's native import verifies the archive
size, SHA-256, CONFIG and platform before load, then verifies CONFIG and platform
in the receiving Docker store. A staging allocation that returns `ENOSPC`
retains that cause in the receipt and points to Machine storage.
Local CONFIG/platform equality remains portable when Docker store ids and
manifest metadata differ. A selected registry failure does not fall back to an
archive, and unknown transfer/load settlement never triggers blind replay.

Build/member dispatch retains the original Action root and controller signature;
the receiving daemon remains the finite transport actor, not a replacement
requester. Its initial exact-Machine codec lookup uses the same signed child
proof, without an ambient Account bearer or unknown-mode fallback. Home verifies
archive origins through immutable rollback/promotion edges, Source custody
and the exact holder installation/grant, never chronological predecessors or
the original requester's current Team membership. Codec projection consumes the
native admission while retaining Account-mode and recipient-envelope checks. A
receiver's origin annotation alone grants no path authority. The native filesystem
owner admits only the proven archive root and hash. Finite operation get/list/push
also retain that parent identity; ordinary Account readers cannot obtain private
child results through another operation alias.

The build phase uses the same source normalization and opaque execution port.
Preapproval discovery declares source builds without executing them and resolves
one actual prebuilt-source variant, not an assumed builder-host variant. For an
index it retains the first runnable descriptor and immutable index digest; it does
not fetch every platform. After review, only the required service/platform pairs
are resolved from that approved immutable index. Admitted builds use those distinct
pairs, native Bake evaluation and separate single-platform exports rather than
rebuilding on each runtime Machine. The
host owns an empty build working directory so native tools cannot discover an
untracked source `.env`; exact source currentness remains enforced. These native
owners do not alone establish a completed separate-builder flow.

Storage admission reads that proven image's `Config.Volumes` together with the
native effective Compose mounts. Multi-Machine runtime admission rejects writable
image, anonymous and named volumes, mutable host binds, and external or network
storage. Explicit read-only overrides, tmpfs, configs, secrets and unchanged
manifest-source binds remain usable; a writable source bind warns. One-Machine
replicas sharing named writable storage produce a concurrent-writer warning.
Bind checks include runtime-created and modified bytes after source custody is
committed; the public source handle does not expose the manifest or filesystem.

Source retention runs only after the Environment receipt settles and its member
results prove the current uniform version. The controller dispatches that finite
continuation to runtime members and the receipt's captured builder. Repository,
stored and build source custody use the same manifest provenance; builder custody
is published before native build effects. Stage-log descriptors retain the Machine,
installation and pinned `.happier/deploy.log` path; local cursor identity detects
rotation without persisting an inode witness in the receipt. Writers create the log
exclusively and never recreate a missing retained log. First-deploy cleanup moves
the closed, log-only directory out of the runtime releases so the same receipt
and cursor can still read it. The normal log retention policy applies there too. The native Compose adapter
records repeated Volume/Network progress notifications once per resource transition
and command; ordinary diagnostics, application bytes and separate build/runtime
source progress remain unchanged. Cleanup removes unchanged manifest leaves, the
pinned log, and emptied manifest or log directories. It preserves mounted paths,
modified application files, shared data and other runtime bytes. Unsettled
Receipts protect their own and referenced release artifacts while unrelated
source, log and archive cleanup proceeds. Shared Docker aliases still require
complete image custody before removal.
After a successful settlement, the native Compose runtime removes images and
exited containers of releases outside the Environment’s serving, rollback, and
in-flight set. It removes only Happier’s exact image tags and leaves volumes and
other workloads alone. A confirmed failed first release drops its abandoned image
aliases after preserving recovery diagnostics. A receiver removes a verified copy
archive after a known load outcome, while the holder keeps restore originals for
the serving and rollback set. Environment Delete removes its owned images and
acts on volumes only as approved in review. In the same `removeTarget` step and
under the same teardown child, each holder member retires its own image archives
for the removed Environment's settled origins. Release retention and Delete keep
every archive that a deployment in another live Environment still descends from
through immutable `promotedFromDeploymentId` / `rollbackOfDeploymentId` edges,
in any Project Source. Only that archive-retirement executor receives this fact:
Home adds `liveReferencedDeploymentIds` to its admitted receipt-history read.
People's history reads never carry it and run no lineage walk. Without a complete
set on every page, no archive is retired. Delete also keeps unsettled work and
the references its header names. Only canonical archive files in this
installation's root for the removed Environment are retired. A failure settles
as the `image_archive_removal_failed` warning beside the successful Delete.
A new Promote from an Environment whose Delete is queued or running returns
`deployment_in_progress` with a link to that Delete. A Promote admitted before
the Delete started keeps its source archive: its receipt is a live reference in
any state.
Delete removes empty local Environment directories after native workload removal.
Mounted paths, files and other nonempty directories are preserved.
A native cleanup refusal preserves the operation outcome. The existing Action
settlement can include optional Machine-scoped warning codes, which the Receipt
shows beside the result. The warning is absent on settlements without a refusal
and remains readable on a failed Receipt through the existing private failure
facts.
The latest attempt's operation log remains available for investigation even when
its failed release's source and images expire. Once another attempt becomes latest,
the older log follows the existing active and retained-release policy.
In 0.3 development, failed activation captures the candidate's masked runtime output
with the native log reader's byte budget before cleanup or predecessor restoration.
The failed receipt's runtime-log read uses its retained activation range, including
terminal stderr, rather than requiring the removed candidate or reading the restored
predecessor. Capture failure leaves the original activation stderr available and does
not prevent recovery. Previously deleted container output cannot be reconstructed.

A nonzero Docker Compose command can also return a typed `nativeCompose`
diagnostic in the Action failure and the opened receipt's Investigation
projection. It records the subcommand and exit status plus a redacted stderr
tail when the executor has a redaction lease or runs the input-free Compose
version probe. Existing failures can omit the diagnostic. Receipt headers and
summary reads retain the existing closed facts.
Older strict 0.3 development readers require the matching schema when a new
Receipt includes this diagnostic.

File and symlink removal cannot recurse
if an application replaces a leaf with a directory.

Retention rechecks signed Environment, link and receipt headers before deletion.
In 0.3 development, the first successful cleanup on an installation reconciles
its existing receipt history. Later deploys read the new attempts and reopen older
receipts with unfinished cleanup. An installation or retention-policy change
starts a fresh reconciliation. Home still supplies current archive references
for the receipts selected for cleanup. An older receipt remains eligible while
a network has a holder or native source cleanup kept entries. If a native cleanup
fails, the next admitted deploy retries from the last successful reconciliation.
Native mount inspection and cleanup share the existing Docker-engine admission.
The same receipt-retention projection exposes protected image CONFIG/platform
identities and their canonical owned tags and activation references. Missing
receipt/image custody or an unsettled protected operation returns unavailable
protection, not an empty set. This is input to the native prune integration;
the projection alone neither verifies Docker's image store nor authorizes pruning.
Failed cleanup and preserved-data diagnostics currently reach the daemon file log;
person-visible warnings, native image/tag protection and archive retirement remain
separate integration work. This source cleanup does not certify those outcomes or
the loaded native journey.

These are partial development-source capabilities. Admitted build/member child
dispatch, mounted receiver distribution and ordered fleet compensation are being
connected through the existing receipt and Machine RPC owners. The accepted
Environment revision comes from the parent's actual admission response, not a
guessed increment or a new current-state snapshot. Missing child authority or
execution wiring fails closed. Scoped semantic preparation/key-bootstrap issuance,
semantic accepted-host continuity after controller changes still require their owning producers.
Joining restores the retained uniform artifacts onto every joining installation
and requires a successful native restore before the existing Domain owner enrolls
routes. When the requested source is exactly the serving release, the rollout
owner treats this as enrollment: it requires the same captured workload inputs,
restores only joining installations, and observes existing members without a
build, migration or activation. Serving-receipt source selection retains exact
repository or stored U even when the editor contains an undeployed B. Changed workload inputs refuse before native
effects. A mixed current-version vector or failed observation leaves the joining
receipt failed and membership unchanged; it does not redeploy existing members.
An explicitly different source remains an ordinary deployment to the full fleet.
Native health can be healthy or unverified when no health check is defined;
unknown and unhealthy results cannot enroll. Successful uniform settlement activates membership only after signed
Domain health is stored. Enrollment retains the serving receipt pointer and
native version IDs. The controller signs the retained pointer in the existing
transition body; the server compares it with the current locked link before
committing membership. Scoped teardown reconciles Domains to the surviving
members before native removal. Target-link replacement retains predecessor
custody independently; unlink consumes the completed teardown proof before
releasing the retired installation. These are development-source paths; the three-Machine join, rollback and
drain journey still needs live proof. The connected native journey and P45's typed
single-writer/data-move remedies remain unfinished; these source changes do not
establish released multi-Machine execution support.

### Public deployment contracts (0.3 development)

Environment `chosen` deployers are exact Account or Team Group references, not
copied roles. Selection is admitted against the Source's current principal
scope. Reads and deployment effects use that same Source admission and the
actor's current qualified membership; an archived Group or removed member does
not retain deployment authority. Definition managers retain management and
deployment access. Changing the selected references shares the existing
Environment revision CAS, including a combined binding/builder edit. This is
development-source policy support, not completion of the Move-to-Team journey.

The shared `createDeploymentTargetCatalogV1` in `packages/deployments` indexes
admitted normalized targets by their complete host or plugin contribution source.
The CLI projection qualifies declaration-local Action and dynamic Resource
references through the single Protocol role traversal. The strict `runtime` arm
retains its required Actions; the strict `data` arm has only optional `dataV1`
capabilities, with omitted groups/leaves unsupported. Both normalized arms reuse
the Protocol role factories rather than maintaining a second grammar. A data
target's optional `dataV1.database.engineId` associates it with a database engine.
This development-source metadata is neither an Action reference nor an invocation
or credential grant. Neon and Supabase declare `postgresql`. Railway declares
separate `postgresql` and `mysql` targets. Selected-target resolution owns
transport selection and custody.
The parent branch reference is one strict provider-project/branch native-id pair,
not a branch name or authority grant. Own-server execution admission reads this same
catalog. A plugin's local target id cannot select the host target. This is
development-source catalog and admission wiring, not installed runtime/data
conformance.

Managed data Actions use the same role admission as runtime targets. Project
preparation needs no fabricated resource id; selected branch and connection
operations prove the exact data link, revision, credential principal and native
provider tuple without a runtime deployment receipt. Neon and Supabase contribute
Account Actions on the Environment controller, with invocation-bound provider
HTTP and Plan 42 secret custody. Preview admission compares the stored parent
coordinates with the template's current data link. Neon saves a new preview
branch's verified, reset connection pair in Create, before Bind or Deploy.
For Neon schema-only Create, the returned child identifies which branch
operations count toward readiness. Project operations from the same reply
can settle alongside the child. Operations identified with a different branch
are omitted from the child's polling and receipt.
Supabase checks its Management API branch status before reading preview
poolers and saving a connection. Project creation and preview branch mutations
never replay an ambiguous write: they re-observe or return an explicit unknown
outcome for exact adoption. A Neon v2 schema-only branch may omit the native
parent id even when ready. New schema-only creates atomically attach the exact
source branch to their existing private correlation annotation. Recovery can
use that annotation when the native parent is absent; an explicit conflicting
parent still refuses adoption.
When Create also saves the connection, Neon resets the new branch’s role password. Ordinary Save leaves the password of a branch you made in Neon unchanged. For a branch Happier created, use the connection saved during Create. If Create left an unused branch without a usable connection, delete that branch in Neon and create it again with Save enabled.
Connection saves return opaque references for pooled
`DATABASE_URL` and migration-safe `DIRECT_URL`; Supabase uses its provider-returned
session pooler for the latter. The normal Environment binding owner binds both.
In development-source PR previews, the controller admits one automatic managed
connection pair for the app. A second pair targets the same runtime variables,
so preview admission reports `deployment_conflict` before creating a child or
provider branch. Select one managed connection in the preview template and
retry the preview. Data links that do not supply automatic connection bindings
can still participate in the preview.
The managed-data sheet reuses template Connect’s replacement review: each existing
runtime variable whose value changes must be selected independently before Bind.
A matching existing binding needs no replacement. Binding identities come from
the shared Environment binding owner, and its revision CAS retains write authority.
A Source manager reviews provider data-role bindings on the Environment's current
controller. The selected managed data Link determines the credential scope, and
the current controller installation receives its seal. A data-only Environment
can prepare this binding before it has a runtime Link.
The link’s optional private `data` leaf retains the native result’s engine, version
and provider-console link. The Data card and Database page share engine naming;
missing facts retain the target title and do not invent a console. These are
link-time facts, not live provider observations. Already-linked adoption preserves
the original content; it does not refresh or overwrite that stored presentation.
Provider link intent is prepared by the existing mode-aware client Artifact
writer; server-visible target metadata receives references, not provider content
or connection strings. The Resource leaves are explicit-refresh snapshots, not
provider push observers or background polling. Account artifact publication,
composed runtime validation and the Plan 44 Workflow caller remain separate
integration obligations; real scoped provider tenants are named release checks.

`packages/deployment-protocol/src/v1` owns private Environment, target and receipt
content; Protocol owns the shared transport and serialized binding leaves.
Binding purposes keep registry, backup, Domain and data-role credentials separate
from application variables. Nonsecret variable sources include deployment facts;
the Machine-grant decoder consumes that same source schema rather than a copied
subset. Purpose materialization and fact resolution still require their owning
runtime producers; schema acceptance alone does not make them executable.

Production telemetry is being implemented for 0.3 development. The standalone
`happier.telemetry/telemetry` Machine role runs the collector only;
workspace-local capture belongs to the existing workspaces role. The host Action
`deployments.environments.telemetry.set` selects the collector and writes its
Machine ID together with the Environment bindings. Its ingest bearer is an
ordinary Account-mode Saved Secret delivered to application installations;
the collector receives only its SHA-256 hash through the signed assignment read.
Changing collectors requires confirmation before deleting the old Environment
partition, including reconciliation when that Machine next comes online.

In 0.3 development, overlapping workspace-local OTLP requests wait for the
capture writer on their open HTTP connections. The receiver acknowledges each
batch after its write settles. If storage cannot keep a batch, the receiver
reports the refused records through OTLP partial success. Capture counts
discarded observations, including PostgreSQL wire observations dropped during
a held write. Dev servers shows that count through the selected checkout’s
live capture list.

The same Action independently selects Metrics, App LLM cost and Exceptions in
private Environment content. Missing choices are off. Project and Source creation
defaults preselect new Environments only. One changed binding CAS also projects
the choices to the collector's authenticated assignments; a repeated selection
does no write. Disabling one takes effect at the next ingest admission while
traces, logs and the other choices remain independent. In unreleased 0.3 source,
arming the saved regression Workflow with Automatic authorizes its declared
`workflow.trigger.add` step. After a successful deployment, a read Action returns
the once schedule from the receipt's finish time and the configured observation
delay. The native step defaults to the Workflow that owns the firing trigger
when the step omits its target. When a manager opens this check from an
Environment with a controller, the saved after-deployment trigger is attached to
that Environment. Its members see it, managers can remove it, and the once
schedule joins the same shared set with Automatic as well as with Ask. Otherwise
the check is personal and the editor says so. When the trigger fires, the Workflow compares
the serving release with the previous distinct
release. It uses the source label from the Account-opened Receipt investigation
and anchors the earlier observation window at the first successful deployment
of the serving release. An intervening repeat keeps that boundary. An
unestablished label or insufficient retained evidence returns Inconclusive.
Either comparable outcome is one health condition of the Environment, keyed by the
measured service and measure. `deploymentServiceHealthNotices.ts` writes it with the
writer saved health checks use, and `readEnvironmentAlertDeliveryForHost` supplies the
Environment's alert choice, so a clean check after a later deployment sends the recovery.
Spend comparisons use the producer versions on the retained calls. The Databases
comparison owner requires matching measured durations for additive runtime
metrics, even when the requested windows are the same length.
Disarming the Workflow stops further automatic evaluations.

App LLM cost reads return the selected collector's token operands, reported
currency and coverage. The Environment's LLM calls view applies the selected
service, version and time window to both the cost Action and the individual
calls. Day buckets can include the normalized HTTP route of the nearest retained
request in the same trace. Calls with no retained route remain in the window's
totals. Each retained call shows its reported cost or marks it as unavailable.
The Environment chart uses API-equivalent prices when available and otherwise
plots reported costs when the app supplies them. Account-placed Usage reads
price those operands using `usage.prices.get` and the invoking Account's model
price overrides. A saved
spend check uses the Account operating its observer daemon. The retained
result identifies that Account and the API-equivalent USD catalog revision.
An incompletely priced population leaves the threshold inconclusive.

The Environment Telemetry tab is the deployment host's reader for this retained
data. Its Endpoints, Traces, Logs and Queries tabs use the selected time window
and the Environment's collector assignment. The tab retains results for the
selected collector, Environment and Account read lifetime. Trace selection opens
the shared request view, which follows the trace into query and correlated log
details.

The Metrics tab follows one selected collector Resource for its window, service
and recorded version. Its inventory includes services that emit metrics without
request trace samples. It uses OTLP HTTP duration and traffic, V8 heap and GC,
and active HTTP requests when the app emits those measurements. The exception
summary follows the Account's entitled native issue records for this Environment.
While the summary is open, the selected collector also pushes the latest retained
exception time without writing the Account issue on every repeat. When the collector
is unavailable, the summary can show the last time recorded on the Account issue.
Open in PRs & Issues opens the latest issue recorded on the Account. The link
becomes available once the Account has a recorded issue. Raw occurrence details
require the selected collector.

For a retained failing request, the selected request can seed a Workflow with
the Telemetry Event and its exact group filter. The
ordinary collector read admission validates setup for the Environment. While
armed, the collector retains one representative per stable shape and reported
service within that Environment and submits its typed evidence through the
existing Automations occurrence admission. The service label is workload
reported and is used for grouping. Captured SQL and log bodies stay on the
collector.
For suspected N+1 and other repeated-query findings, a configured Database
Workbench trigger receives an observation when every query in the finding
matches the same single admitted database binding. Findings with missing or
ambiguous bindings remain in the collector's capture.
For a native rollout, the tab reads the serving receipt for confirmation that
the application received its managed collector bindings. Once the receipt
confirms delivery, collector status distinguishes waiting for data from the
timestamp of the latest retained observation. The tab reads status and the
selected list while it is visible and focused.
For a hosted Environment, collector status shows whether the assignment is
stamped. If the binding is configured and no assignment is stamped, the tab
shows that the change needs a deploy. Once the provider has acknowledged the
binding, the tab waits for retained samples and offers redeploy guidance.
Receiving shows the latest retained sample, which can predate a rotation.
Settings uses the Environment binding owner. Clear capture deletes retained data
for the selected Machine worktree or managed Environment after confirmation.
Agents use the Clear capture Action's approval settings for the selected Environment.
The Environment tab shows an unreachable collector as unavailable.

In the Services Apps list, the optional [Requests column](collection-presentation.md#model-and-presentation)
reads the same collector assignment. Its 24-hour number is scoped to the
Environment across emitting services.

Native launch preserves a project's authored telemetry values. Empty declared
slots receive the managed OTLP HTTP/protobuf endpoint, authorization header,
service name and resource attributes. The managed `OTEL_METRICS_EXPORTER` value is
`otlp` only when Metrics is selected,
and `none` otherwise. A same-Machine container reaches the
loopback receiver through `privateServiceContainerBridge`. When the receiver
publishes after a daemon restart, OwnServer recovery restores the retained
exporter's original relay alias on its Compose network. The deployment can
send new telemetry without recreating its containers.
Sampling variables remain absent unless a person selects a ratio; explicit sampling uses the
standard `parentbased_traceidratio` sampler and argument through ordinary
Environment bindings. **Trace sampling** in the Environment's Telemetry settings
sets those variables for the next deploy. Native Compose services receive them
through declared `OTEL_TRACES_SAMPLER` and `OTEL_TRACES_SAMPLER_ARG` slots.
Saving the collector configuration preserves the sampling choice.

When a Team Environment has no collector,
**Deploy a collector next to your relay** opens the existing Store review in
that Project and asks the person to choose the destination Machine.

Vercel Telemetry setup asks the person to choose a public HTTPS Domain for
the selected collector's App. The picker refreshes the admitted Machine
association and lists Domains in that App's Environment. The Domain owner
requires an active route whose origin matches the App deployment and controller
installation. Eligible routes serve a direct public Caddy listener or a prepared
Cloudflare Tunnel. An older Domain without the collector reference needs a
fresh Add review. Saving sends the exact selected Domain to the reviewed
telemetry Action. The Action resolves the HTTPS endpoint for the exporter.

Own-server Deploy review shows the selected remote telemetry collector Machine
and when its private route resolves. When the deploy starts, the executor reads
the collector Domain topology under the accepted Receipt and uses the shared
private origin. Reviewed Domain setup saves the binding it reviewed for
the exact private placement in the protected Domain body, with or without a firewall. Verify and launch
require Caddy's live publication to match that binding exactly. Add leaves the
private placement unavailable when it cannot retain an enforceable binding. If
the Machine has no native interface for the selected private network, restore
that interface and review Add address again. A direct public HTTPS placement
can still settle independently. If the binding is absent or the publication no
longer matches, launch returns
`private_scope_unenforceable`. In the affected Environment, use Add address
for the telemetry collector in Domains and review the private route to settle
the binding again. Verify reads the current Machine state and records the
result on the Domain.
The review carries the Machine identity without the route address or bearer.
Home admits these launch reads for the accepted build or member child
(`readAcceptedLaunchCollectorInTx`): the collector Machine the Environment
selects now, placed through the Source owner's Machine admission, the
Environment's Domain list, and the Domain content captured on that collector.
Another Machine or Environment, a removed selection and any other route stay
refused.

For Cloudflare Workers, reviewed Telemetry settings synchronize one
destination each for traces and logs on the connected Cloudflare Account.
A newly allocated destination stays disabled and secret-free until its assigned
slug is saved on the existing runtime Link. Moving the collector updates the
owned destinations. Turning Telemetry off or deleting the Worker through
Happier releases the destination slugs recorded on that Link.

Saving returns `wrangler_required` with the destination names and API slugs.
The Telemetry sheet offers a setup brief that copies or sends only the public
signal types and destination names. Add those names to the Worker's Wrangler
observability configuration and redeploy. The Cloudflare credential needs
Workers Observability Write.
Cloudflare’s destination list returns the configured headers with their values,
so members of that Cloudflare account with Observability Read can read the
collector bearer.
[Cloudflare Workers OpenTelemetry export](https://developers.cloudflare.com/workers/observability/opentelemetry-export/).

The reviewed bindings write registers the Vercel exporter with the selected
collector after Vercel acknowledges both managed exporter variables. Changing
the Vercel collector clears that registration until the next acknowledged sync.
On Vercel, Rotate keeps
the running deployment's bearer valid until a successful serving deploy built
against the acknowledged runtime Link revision takes over. The pending digest
stays in Home and is absent from the Environment and Link reads.
For Workers, the bindings write makes the candidate digest available to the
selected collector before Cloudflare updates the destinations. A bearer miss can
trigger a signed assignment read. Concurrent misses share that read. A successful
read satisfies later misses until the next assignment change or explicit refresh.
The collector uses the candidate for provider preflight and continues to accept the serving
bearer until Cloudflare acknowledges both destination updates. Home then promotes
the candidate and notifies the collector to retire the old digest. Clearing
telemetry withdraws both digests. Workers still need the Wrangler configuration
above to start exporting.
Pages currently does not consume the managed collector input.

The Own-server launch settles per-service telemetry facts in the serving
Receipt's private `machineResults[].telemetrySampling`. Select the exact Machine
installation and service. The optional `provenance` is `authored` when an
authored sampler or argument won and `managed` when a managed sampling binding
won. When Compose selects the app's own collector, launch records
`collectorOrigin: 'appOwned'` on the same service entry, even without an observed
sampler. `declaresNoOtlpKeys: true` means native Compose reported no telemetry
variable names for that service, including names resolved from `env_file`. The
Telemetry tab offers the existing Add Telemetry handoff for those services.
An omitted fact is unknown, including on earlier receipts. This record carries
no variable contents, collector endpoint, token, sampler value or ratio.
Contributed targets omit collector origin when
their serving launch cannot attest it. In the Environment’s Telemetry tab, the
service name accompanies this status when the exact serving Receipt attests it.

The cross-Machine source path uses an ordinary Domain with
`target: { kind: 'telemetry' }`. The Domain owner captures the selected collector's
native placement and resolves its observed Caddy `privateOrigins` against the
workload Machine's shared private network. An absent route or unrelated network
returns a typed unavailable result. The admitted launch reads topology through
the existing Domain Verify child with its exact retained capture; it does not
repeat Source authorization. Native loopback collectors retain the existing
gateway bridge for the receiver's lifetime, restore it from the installed Caddy
route after receiver restart, and close it when the receiver is withdrawn.
This path still requires composed native reachability validation.

The in-development deployed collector App uses the existing own-server Compose
lifecycle and dev-box image owner. It runs the daemon with a dedicated volume
for the whole `HAPPIER_HOME_DIR`, retaining enrollment credentials, installation
identity, device-local keys and capture data together. Compose exec/putFile is
the native carrier for managed enrollment: the container creates an auth request,
the host approves through `approveTerminalAuthRequest`, and the container claims
and persists its own credential from Home. The enrolled container Machine is the
collector selected by `telemetryMachineId`.

For that App, its accepted deployment receipt identifies the native host while
Account-mode Machine metadata carries the private service name and declared
port. The same telemetry Domain routes to the observed service containers.
Service identity and port are excluded from Home's public Machine association.

When the controller host belongs to another Team member, the enrolled App keeps
a credential for the deployer's Account on that host, under the same
trusted-custodian model as the deployment secrets that host already receives.
Newly issued App credentials bind to the enrolled Machine and are revoked by
the existing Machine owner on App teardown or Environment deletion. That binding
survives redeploy and pairing-request retention. Live sockets subscribe to the
same terminal credential's withdrawal; an App first completes ordinary HTTP
Machine registration before it can open a live stream. Unbound pre-D39 App
credentials have the same signed shape as ordinary terminal credentials and retain
ordinary terminal behavior. Re-enrollment issues a bound credential that follows
the Machine lifecycle; it does not individually identify the old unbound bearer.

Only this App placement declares `HAPPIER_DEPLOYED_TELEMETRY_PORT`. The same
receiver uses that fixed container-interface port; all other placements retain
their localhost listener. The existing Domain/Caddy owner supplies TLS ingress,
and the existing ingest bearer still selects and authenticates the Environment
partition. Source-driven guest CLI installation uses Home's existing guest CLI
export and promotion owner; publishing a P6-capable dev-box image remains with
the image/release owner.

Telemetry content stays on the selected collector Machine; Home and the relay
do not store it. For a Team Environment without a collector, setup offers the
existing collector App deployment when no always-on Team Machine is known. It
does not implicitly select a personal Machine. Teammates read through the
existing transport under the Environment's data principals; collector Machine
ownership is separate from that read authority. The Environment's R16 access
list authorizes telemetry reads once; database agent access settings govern
database operations and add no telemetry read gate.

Triage in the App and a paired Terminal use this admission for both a page of
Environment issues and an exact issue. Home binds the selected collector to
the requesting Account's Environment access. An unrelated Account receives
the typed refusal before the collector is called.

OTLP header values follow the [exporter configuration specification](https://opentelemetry.io/docs/specs/otel/protocol/exporter/);
resource attribute separators follow the [Resource SDK encoding specification](https://opentelemetry.io/docs/specs/otel/resource/sdk/).

In 0.3 development, Environment Settings also exposes registry bindings through
the ordinary `deployments.bindings.set` Action. A manager chooses an existing
target link, registry origin, pull-only or push-and-pull access, and a Saved
Secret reference with its selected revision. The editor does not open secret
material. An access or secret change at the same address replaces that binding;
changing its target or origin removes the old structured identity and sets the
new binding in one patch. Removing a binding uses the same canonical identity
projection. The Account mode, picker and Action owners retain their existing
custody and encryption decisions for plain and E2EE Accounts.

Stored-definition sub-revisions are resolved by the deployment-protocol
Environment owner for host preparation, promotion, template instantiation and
server admission. A bindings-only edit retains the definition revision. A
changed definition document or its ordered service/profile selection advances
it; replacing a repository definition is not a stored-definition edit. Hosts
apply the same rule before sealing encrypted content; ciphertext is not a
server-readable definition.

Stored-template preparation lives in
`packages/deployments/src/templates/prepareDeploymentTemplateInstantiationV1.ts`.
It consumes the registry's pinned strict descriptor and P41-parsed Compose,
preserves existing services, and plans the selected data-service dependencies,
public defaults, opaque Saved Secret bindings and declared generation profiles.
Create inputs identify selected template Domains with
`domainBindings: [{ templateDomainId, hostname }]`. Preparation admits those
ids against the pinned template; in 0.3 development, an undeclared id returns
`template_domain_unknown`, including a selection mixing declared and unknown ids.
Stored App Presets can retain the same optional `domainBindings` alongside
`bindings` for a catalog App. Machine Setup forwards these selections into its
ordinary template child and binds the reviewed child to that saved intent.
The same preparer fills declared public defaults and omitted generator selections
through `buildCatalogAppTemplateBindings`, after explicit selections and retained
upgrade bindings. A preset's `bindings` carries public values or Saved Secret
references (with `resourceRevision`), never plaintext for a secret-typed variable.
Generated selections retain only the declared key; apply creates Saved Secrets
and sends their references through `deployments.bindings.set`. Preview generates
no bytes. Missing required variables without a default or generator return
`template_variable_required` with the variable key in `details.key`.
A required template Domain without a selection still returns
`template_domain_required`; Setup does not invent a hostname. These inert
selections survive preset source copies and capture; authored Compose App
intent does not accept template Domain selections.
The signed intent projection and installer share `readDeploymentTemplateDeployIntentV1`
to decide whether selected Domains imply a first deploy for a new Environment.
Selecting Domains when installing into an existing stored Environment requires
an explicit Deploy in the same review. Without it, preview and apply return
`required_fact_unavailable` with `activeDomainMembers` before writing. A
repository proposal changes the definition. Add Domains after merging and deploying.
Preparation admits the selected
hostnames as lowercase DNS labels (letters, digits and interior hyphens,
separated by dots; IDNs use punycode). Other forms
return `template_needs_review`. Presenters forward the choice and display this
typed refusal; consumers trust the admitted hostname.
In 0.3 development source, the selected Domain's HTTP health declaration is
optional and is retained unchanged when present. Its absence permits ordinary
reviewed deployment and Domain creation, with health **Not checked**; native
routing omits active HTTP checks and health authentication exemptions. Malformed
supplied declarations still fail schema admission.
In 0.3 development, the named Supabase Dokploy template can declare HS256 JWTs
using an independent generated signing secret and a typed Supabase role payload.
Hash helpers count hexadecimal characters, including odd lengths and literal
prefixes. Normal installs and preview companions create these through Saved
Secrets; descriptors, bindings and Action results retain references only. A
selected signing dependency must also be generated in that installation and
phase; using an existing Saved Secret as a signing input remains unavailable.
Secret-bearing mount content still requires review and is never published as a
public file. Other templates retain their existing helper admission.

Connection outputs remain Compose interpolation expressions; preparation never
creates a secret, resolves a credential URL, writes content or deploys a service.
Replacing an existing variable binding, including with a generated credential,
and conflicting application connection keys require explicit per-key Replace
choices before any secret creation.

The private Environment content's optional strict `template` leaf records the
exact registry pin, pristine selected `compose`, applied stored-definition
revision/digest and selected service/health/data/export/login hints. The retained
Compose precedes binding substitutions, companion and volume choices, and local
edits; it is the next three-way merge's baseline, not the applied definition.
Applied Compose stays in `definition`, credentials stay in `bindings`, and no
template catalog or secret-reference map is copied into this metadata. P45 owns template semantics at the existing Environment CAS owner;
the ordinary stored-content writer remains the sole Compose writer. Metadata,
binding and stored-definition changes retain their separate owning admissions.
Canonical initial creation may include prepared template provenance. For later
updates, the ordinary writer preserves `template`, the binding writer changes
only `bindings`, and the narrow template writer changes only `template`. The
template writer shares the existing Environment lock, revision CAS and
publication; its stored-definition revision/digest must match `definition`.
For encrypted content the authorized host must enforce the same leaf ownership
before sealing; the server does not reinterpret ciphertext as plain content.
The development `deployments.templates.instantiate` Action routes stored-content
requests to the persisted Environment controller, or the reviewed controller for
a new Environment. A repository proposal instead selects an admitted Project
workspace and executes on that checkout's Machine. Its runtime target may be
another installed Machine. Preview reads the exact ready registry pin and the
current definition without generating secrets or writing Artifacts. Repository
review includes the exact base commit, Compose path and before/after files; apply
uses the shared SCM worktree/commit/PR composition and returns the exact PR.
On the requester's own checkout Machine, repository Apply uses its admitted root
to look for a workspace association before retiring the scratch worktree. Home
scopes this read to the requester's workspace references at its portable Home ID.
Merge and deployment are separate Actions. Stored apply uses the ordinary Compose
writer. Both paths use normal agent Ask policy, P42 generation and binding custody
and the metadata-only CAS route. A later failure returns
an Action failure whose details retain acknowledged secret refs and Environment
revisions; an unknown secret candidate is distinct from an acknowledged save and
must not be blindly regenerated. The existing Action operation owner rejoins
the same creation intent across transport retries, retaining its terminal partial
result rather than repeating generation. Preview does not reserve an operation.
The registry owns one enabled app-source admission for each selected read;
template generation does not repeat contributor admission for each secret.
Each new content write checks current Project Manage permission and its captured
Account or Team owner through the Artifact writer's `beforeWrite` admission.
Admitted sharing uses local cancellation, and an unrelated Project Source
revision change does not interrupt installation. Environment and content CAS
remain with their existing writers.

The Environment's catalog update notice opens the same selected-item read and
template preview/apply flow. The review shows the proposed Compose and public-file
diff, preserves hand edits and Saved Secret refs through the pinned three-way
merge, and saves without deploying. Removed or unchecked sources offer the
existing source editor and an explicit retry; observing an update never changes
the running app. New installations retain the selected pristine Compose in that
existing private provenance, so replacing a mutable catalog entry does not remove
the merge baseline. Earlier records without it still use their immutable registry
pin when the original source remains available. If that original descriptor is
unavailable, update returns `template_source_unavailable` without writes; edited
Compose and retained applied Artifact revisions cannot reconstruct it. Restore
the exact original source and retry when available, or install the current
template as a new Environment and transfer desired edits explicitly. No baseline
is guessed for an existing installation. Matching unreleased 0.3 readers reload
together; older strict development readers do not accept the added private field.

In development, an optional closed `deploy: { requestKey }` intent makes catalog
installation one template Action leaf. Preview discloses that effect. After the
stored definition, bindings and template metadata commit, that controller calls
the normal own-server deployment preparation owner and deploy transport, which
admit the runtime target independently of executor placement. It retains the
original template approval and operation, with no second root or controller-child
handoff credential. It passes the exact
definition it just committed; there is no result-binding port or provenance
lookup between separate leaves. For a new Environment with selected template
Domains, including optional Domains with an address, this same owner adds the
reviewed deployment intent when the caller omits it, using the Environment
creation request key across preview and apply.
The Store consumes that review for both first install and retained retry;
explicit deployment intents stay unchanged. Other inputs without `deploy` only
instantiate.
For a new Project, preparation reads only the Source allocated to that admitted
creation request, using the existing allocation relation. It does not grant
reads of another Source. A rejected signed HTTP proof returns
`action_forbidden` with the closed authorization-refusal phase when Home supplies
one; it does not mean the person signed out. Template authorization failures
retain that cause alongside the acknowledged partial result.
An applied install carries the normal successful deployment receipt. A failed
preparation or transport, or an unfinished deployment, returns a deploy-phase
partial result retaining the actual Environment, target, definition, Saved
Secret refs and any accepted deployment/operation reference. Retry is a fresh
Machine setup plan/apply for unfinished apps, not a replay ledger or another
creation of completed apps. Explicit Deploy Require is folded into the parent
review through the existing host-reviewed-child policy owner.

Direct Machine Setup and applying a saved preset both install catalog Apps
through the Run admitted by Setup Apply. The installed native Setup leaf and
the signed remote leaf use that same accepted Run to associate the reviewed
App actions with the saved Machine setup. Setup Apply admits the selected
catalog App's deployment operands along with the Machine. The installed Run
dispatcher uses this admission to obtain an Action-specific proof from Home
before the deployment controller reads retention or prepares the App.

The strict template review retains the selected descriptor's optional
`firstRunSetup: true` hint, including inside the Machine setup parent's app
reviews. It describes first-visitor administrator setup; it does not report that
the app is configured or create a credential. In development (0.3), the
Environment Overview consumes that hint and the catalog's declared login fields.
It shows the runtime username, uses the shared Saved Secret disclosure controls
for secret values, and offers an admitted serving address for first-admin setup
or the Domains panel when no address is available. The guidance stays conditional:
an already configured app uses its existing administrator. Captured image
references and manifest digests identify the serving receipt; a new deployment
can resolve a newer tag, while an exact release keeps its captured digest.
Loaded-runtime verification of this presentation remains pending.

For new Environments, the host reads the requesting Account's exact private
Project-defaults Artifact and captured Account preferences, then uses the shared
defaults resolver. Preview includes the resolved values and their provenance;
existing Environments retain their configured values. Declared memory minimums
are compared with one snapshot from the existing Machine sampler, preserving
unknown observations. Disk capacity stays unknown until the workload filesystem
is identified; another filesystem's free space is not substituted. This finite
review starts no collector or polling loop. The Action owner retains the review
for a present-user prepared invocation or durable Ask request and repeats
preparation before dispatch. Changed capacity or Project-default revisions return
`approval_stale` before secret or content mutation; a newer sample with equal
capacity remains the same reviewed fact. The semantic host repeats the comparison
on entry to apply.

The composed native journey, proposed-template native risk preflight and
repository-PR destination remain integration work. The current native candidate
override is limited to promotion, and P42 review materialization requires a
persisted candidate Artifact; template preview stays read-only. This is not
released template or backup-runner availability.

An opened Environment requests a finite update observation for its exact template
through the existing registry owner, under the original Account's current
Environment and Source authority. Unrelated content edits may retain the same
template observation; a changed template, withdrawn authority or explicit refresh
invalidates it. Late older checks cannot replace a newer observation, and hiding
one consumer does not cancel another consumer's read. No background update loop
or deployed-content mutation is implied.

Explicit busy-deploy supersession uses the existing deploy transport's optional
`whenBusy: 'supersede'` and one protected `pendingDeploy` envelope. Receipt,
approval and pending provenance use the same serialized source schema. The
pending field stays outside Environment content and public headers; an exact
Environment read may return its protected envelope. Automation occurrences are
references to the Automation owner's current evidence, never caller-asserted
trigger authority. Storage admission owns replacement/take CAS and mode checks;
the controller owns settlement/reconnect re-admission, not a server queue or timer.
The current server stores the envelope in `DeploymentEnvironment.pendingDeployContent`
and returns `kind: 'pending'` with the Action operation id, without creating or
dispatching a second receipt. Replacement, exact replay and take use the existing
Environment transaction and Artifact mode/currentness checks. Settlement and
offline cancellation publish the existing Environment hint; a new receipt takes
the field atomically, runtime-link replacement clears it, and adding a data link
preserves it. When nothing runs, any newly admitted deploy (ordinary, "Deploy when
finished" or a push) replaces a wait that was left behind and starts. A replaced
push stays in the history as skipped, and an older push never replaces a newer one. Pending content mode follows the Environment Artifact's owning
Account, not an independently owned Team receipt Artifact. Re-admission refreshes
the outer row/link CAS while retaining the exact protected reviewed intent;
successful settlement may have advanced the same link's serving revision.
Preparing a new candidate Artifact from the retained intent does not replace
that intent or expire pending state with the repeat-key cache. Once a receipt
has been admitted, its own exact Artifact replay correspondence remains strict.
The pending consumer keeps the same accepted Action invocation and observes
relevant Environment changes through the existing push owner. A signed pending
admission also records server-authenticated requester, Home, operation, request
and controller-installation correspondence beside the protected envelope in
the same JSON field. Environment reads project that correspondence without
creating an operation or executing a deploy. After host loss, an explicit fresh
prepared Deploy from the same requester can restore the qualified operation
through the existing host runner. It must recheck the signed root, current
Source rights, controller installation, outer CAS and opened intent/candidate
before restoring the operation; correspondence itself grants no authority.
Historical unstamped envelopes remain readable but do not acquire requester
identity from their reader. Pending cleanup
requires a fresh signed cancellation context and an exact protected-content CAS;
an ordinary Account bearer alone cannot clear the field. When a host reload has
removed the in-memory operation, fresh signed cancellation sends the existing
operation Address to `POST /v1/deployments/pending/cancel`. Home locates the
retained admission by its captured Account, Home, controller installation and
operation Address, then delegates to the same pending writer. The original requester, Home and captured controller installation must
match; transferring the current controller does not transfer the pending
admission. The writer clears only the observed protected envelope and revision,
then publishes the existing Environment hint. Refused cleanup leaves the
accepted invocation active rather than aborting it first.
Authenticated trigger ordering, approval/operation supersession and
the full advancing native journey remain integration work. Compact preparation
opens the retained source pin before candidate authoring; a changed stored
definition still receives the native owner's ordinary stale-approval refusal.
An explicitly retained source method that the candidate producer cannot honor
refuses before publication rather than selecting another method. Compact retry
observation is under integration validation: after ordinary authorization and
approval, it rechecks the protected intent and original candidate, then joins
the exact active, nonterminal invocation before any new candidate authoring.
The runner retains its original input, child and token identity checks; observation
cannot recreate an operation or replay a terminal result. These boundaries do not
establish the complete cold-recovery journey. Unattended recovery of another requester's encrypted pending intent
is not enabled: a reader, Source owner or daemon custodian is not inferred to
be the original requester, and requester credentials are not persisted here.
Remote cancellation uses the existing signed Action root, original reviewed
envelope and canonical operation operand mapper; the receiver remains the
authority for binding that reviewed Address to the requested operation.

Native deployment operations retain the originating API token, Home and
Environment in the existing host-private invocation metadata, including while
approval is pending before a receipt exists. Environment-scoped token reads use
that exact origin on the operation's recorded Machine; neither a controller move
nor an absent receipt selects another host. Both operation-get versions guard
the retained record before a domain lookup or wait and recheck the admitted
credential's currentness before disclosure. Reusing a request key from another
token cannot join the original invocation. This metadata follows the existing
native-operation retention lifetime and is absent from public snapshots; missing
custody is not reconstructed from display attribution. Ordinary Account and
Machine-grant observations keep their existing authority. Home issuance of the
Environment-only operation-read root remains subject to the original operation's
custody, not the current controller's identity.

In 0.3 development, a token limited to an Environment can also name
`deployments.rollback`, `deployments.restart` and `deployments.backups.run`;
`API_TOKEN_ENVIRONMENT_WORK_ACTION_IDS_V1` is the one list and
`evaluateApiTokenGrantV1` the one place that decides. As soon as the grant lists
Environments, that Environment alone admits the call: Home binds it at mint, the
installed computer compares it with the decoded input, and a computer in the same
grant does not open another Environment on it. A token without Environments keeps
its computer grant for these Actions. Each of them records the originating token
like a deploy does, so only that token can follow the operation. Naming the Action
is the person's yes for it. The Deploy from CI sheet offers the three as
switches that start off. A rollback goes only to an earlier deployment of the same
Environment. It may carry `restoreBackupId` and then also puts back that
Environment's own copy made before a migration; the sheet says so beside the switch.

In 0.3 development, `happier actions get deployments.deploy --github-actions
--environment <id> --server-id <profile>` emits a copyable GitHub Actions steps
array. Generation checks the selected Home's current Account mode and repository
Environment through the existing Action readers. Stored definitions refuse with
`needs_repository`; unverifiable Account mode refuses with `client_required`.
On an end-to-end encrypted Account the binary's in-process SDK seals the request
only when `HAPPIER_TOKEN` carries an Account key. The Environment-only token carries
none, so a CI deploy is refused at the controller with `client_required` and
`details.requiredFact: 'api_token_encryption_access'`. The App's Deploy from CI sheet
says so before it creates a token.
The step uses the installed `happier` binary, the selected Home's canonical URL,
`secrets.HAPPIER_TOKEN`, the event SHA and the run id/attempt as its request key.
It does not embed a token value or select a deployment Machine.

Placement for an API token reads one content-free fact before submission:
`GET /v1/deployments/environments/:environmentId/controller?serverId=<Home>`
returns `{ serverId, environmentId, controllerMachineId }`. Home answers only when
the token's grant admits a deploy, rollback, restart or backup there (an ungranted
Environment refuses the same way whether or not it exists) and the Account may
deploy it now. A deploy and a rollback use it; a restart and a backup name their
computer themselves, and the rollback of a hosted Environment, which has no
controller, uses the ordinary computer choice. The answer is routing, never a
Machine grant; the submission is still admitted at Home against the current
controller. Its success also confirms the authenticated Home identity, so a fresh
CI runner needs no saved Home profile. The full Environment read stays closed to
scoped tokens.

The emitted `--wait --json` invocation observes the exact returned operation
address on its original host, carrying the submitted Environment explicitly.
It never infers an Environment from a token grant, retargets to a new controller,
or submits another deployment to learn an outcome. Confirmed success exits 0;
failure exits 1, an approval hold 3, an unavailable Machine 4 and an uncertain
outcome 5. Invalid invocations may exit 2. Acceptance or an unsettled operation
is not reported as success. These source-owner checks are not composed CI/runtime
certification.

In development source, person-authored token create/update can save Automatic
consent through the existing exact-operation approval owner.
The choice is the optional `ApiTokenGrantV1.deployApproval: 'automatic'` flag,
valid with every grant that names `deployments.deploy`, by its id or its group, on the
Environments the grant covers. Other access doesn't change it; without the deploy it ends.
Both direct grant authoring and the deployment choice use the same person-proof
producer. A person's approval of an Agent's token create starts it on Automatic too; raw Account or terminal attribution alone does not supply consent.
Ask removes the flag, and ordinary token revocation withdraws the credential.
No private consent record, token Self consent read, or Environment-content basis
is retained. Later Environment edits, including becoming Production, do not
withdraw Automatic, and neither does an Account Ask setting; a Team's Ask still wins. E2EE
content access uses a separate encryption-only wrapping facet inside the
protected invocation, not the bearer secret, and is disposed with the invocation;
the daemon does not borrow another Account's credentials. These checks do not by themselves
establish the complete emitted CI step or saved-trigger journey.

The development token-inventory reader for Move requests complete non-secret API-token summaries from the
existing Account token owner with `includeChildren: true`; ordinary lists keep
their root-only default. The present-user token update route can renew a root
or a child's own current authentication evidence without replacing its bearer
or widening its grant. Child renewal accepts no configuration edits, and parent
renewal does not copy consent to existing children. Update acknowledgements read
only the exact Account/token row. These development-source token operations do
not establish complete Move, saved-trigger consent or unattended CI execution.

### Withdrawing an Environment attachment (0.3 development)

The Home's V3 trigger mutation accepts the Automation ID, exact trigger ID and
trigger revision. An admitted Environment manager can pause another Account's
attached schedule or remove one of its attached triggers. The mutation runs
through the same trigger owner and publishes against the author Account. A
successful manager request returns `{ withdrawn: true }`. Author requests
continue to receive the Automation detail.

In the Environment’s Automations list, the exact peer schedule has **Turn off**
and **Remove trigger** in its menu for a manager. The list refreshes from Home
after the withdrawal and keeps the author’s Workflow private.

Re-enabling a trigger and changing its authored definition require the author's
ordinary edit access. Pausing an Event that binds its private definition to the
trigger revision requires that same author access. A manager can remove that
Event without opening its definition. Other triggers in the set and saved
Environment opt-ins keep their own revisions and owners.

### Repository-trigger deployment filters and saved consent (0.3 development)

The canonical Workflow starter catalog exposes `deploy-on-push` through
`workflow.starters.list` and `workflow.starters.resolve`. It is an unsaved,
deterministic Workflow containing one `deployments.deploy` Action and no Agent
or enabled trigger. The person binds `serverId`, `environmentId` and
`targetLinkId` when saving a repository trigger; the admitted occurrence supplies
`sha` and `requestKey`. The Action uses `whenBusy: supersede`. While a deployment
runs, eligible GitHub and GitLab pushes share one pending position per
Environment. When it settles, only the newest pending push deploys. History
keeps each skipped commit with the reason it was replaced. Resolving the
starter grants no consent and starts no work.

The development Workflow trigger owner accepts `deployment: {branch?, paths?}`
on `workflow.trigger.add`. The update Action changes that selected trigger's
private configuration through `patch.deployment`; `null` removes it. This
configuration is stored with the existing mode-aware Automation Workflow
context. Routing/filter configuration alone is not an Action approval.

The same add/update Actions use the generic `actionApproval: 'automatic' | 'ask'`
choice (`patch.actionApproval` on update). Automatic records that person's exact
trigger and materialized effects in the existing private `actionApprovals` context
through the shared standing-consent producer. A `deployment_sha` binding permits
only the commit SHA and invocation request key to vary; authored non-SHA operands
remain exact. Ask records no proof. The omitted-choice default is Automatic
for a verified person, Production included, and for an Agent's request that a person
approved to create the trigger: the question says so. An Agent's update has to name Automatic. Without that yes it is Ask. A trigger created
switched off keeps the yes for when the person switches it on. The default is decided when saving, not when reading saved consent.
Agent/automation attribution alone supplies no person consent. Failed saves cannot
publish it, and Ask withdraws the matching proof. A person's own or approved edit of what the trigger runs with, a sibling's
edit and switching off and on again renew it through the same producer; any other edit of these drops it.
Pausing the outer Automation retains its per-trigger configuration and proof.
An Environment-content edit, including changing protection to Production, does
not withdraw saved Automatic. The stored reader normalizes the actually emitted
older deployment-only proof into the same generic operation without renewing
person consent or reading its former Environment basis; new saves write no basis.

The claim freezes only the selected unbound proof and the admitted event input;
it does not prepare a candidate or create deployment Artifacts. The ordinary
receiving Action executor prepares the native candidate after the Run is accepted.
Its existing approval reader compares the actual post-hook, pre-native semantic
input with the selected saved operation, then binds that proof to the exact
prepared candidate input through the generic reviewed-child issuer. Native
candidate/domain admission retains its ordinary Source and target checks; those
checks do not reconstruct a full-Environment consent basis.
Each fresh admission reads the selected saved consent. Its live continuation
retains the exact private proof through dispatch; it does not re-admit the same
work. A copied manual input, another trigger, revoked proof, changed dependency
or unavailable native proof retains ordinary approval policy at a new admission. Explicitly stricter live policy still wins. This writes
no scoped Actions preference and creates no second approval authority.

A source-composed journey resolves this starter, saves person consent and
runs two event SHAs through the production coordinator, native preparation and
receiving consent owner. Its authenticated Home/Artifact transports and Docker
process are test boundaries; it is not a loaded-UI or real-tenant certificate.
In current development source, the Home Workflow-origin issuer authenticates the installed
Run publisher and exact signed request, current Run custody, Environment/Source
authority and placement without requiring Home to decrypt standing consent.
That root proves execution origin, not approval: native preparation and the
receiving executor's ordinary live/shared exact-input approval still apply.
Ordinary Ask, encrypted snapshots and an unbound trigger template must not be
turned into consent by publisher identity. Current public-build, sender/receiver
and native cleanup checks are still required before claiming a complete
Home-issued journey; no new approval store or publisher waiver is introduced.

In current development source, GitLab push and merged merge-request Events join
GitHub in the same Automation admission and deployment controller. GitLab setup
uses the existing catalog Action `gitlab/setup-repository-event`; its exact
Connected Account resolves the repository on the configured deployment. Configure
the returned source through the ordinary durable webhook endpoint Actions and
register that endpoint with GitLab for push and merge-request delivery. The host
verifies `X-Gitlab-Token` before persisting delivery, using the shared signed
webhook verifier boundary. The token remains in host credential custody.
Self-managed deployment base paths are part of repository identity. Real GitLab
tenant delivery remains an owed release check; this source description does not
establish a loaded or released integration.

For an opted-in trigger, the controller reads the normalized GitHub or GitLab push
or merged pull/merge-request occurrence. Its declared `sha` input receives `payload.after` for a
push or `payload.pullRequest.mergeCommitSha` for a merge. Its declared
`requestKey` receives the Automation owner's admitted occurrence key. The
Workflow's deployment Action must consume those values; private event content
cannot replace the admitted identity or choose an Environment or command.
Other Workflow triggers retain their generic input binding.

Push branch mismatches and deleted refs settle as skipped before an accepted
snapshot, Environment/Source reads or native candidate preparation. A short
branch name matches its exact `refs/heads/` ref; an explicit ref matches exactly.
For a relevant event, the controller re-reads the Environment's current
controller and ProjectSource repository identity. A branch-filtered merge uses
the admitted SCM PR read's actual base branch; the event's missing base branch
is never replaced with a default branch. These checks precede native candidate
preparation; ordinary current deployment authority and Action policy still apply
at dispatch.

The Run admission in `apps/cli/src/daemon/workflows/production.ts` holds pull
request code from outside contributors for a person. A merge is recorded there
as admitted on its merge commit instead, which pins the Run's checkout. One rule
covers every forge: the event is `automation/pull-request-merged-v1`, or
`automation/pull-request-lifecycle-v1` with action `merged`, and its
`pullRequest.mergeCommitSha` names the commit. Each forge's normalizer sets that
field only from the forge's own delivery or answer:

- GitHub: `merge_commit_sha` of a merged pull request. Its repository Events
  report a merge without the commit, so polling reads that pull request once; a
  failed read is retried before the source moves on. An account that may not read
  the pull request gets the merge without its commit, and later events still arrive.
- GitLab: `merge_commit_sha`, or `squash_commit_sha` where a fast-forward project
  makes no merge commit. A fast-forward without squash names neither, and the
  merge event is refused.
- Bitbucket: `merge_commit`, completed to its full hash through the API. Without
  one, the Run waits for a person.
- Azure DevOps sends no merge event to Happier.

The Git checkout owner fetches a full commit hash the local repository lacks from
its configured remotes before refusing it.

The current normalized event supplies no forge deployment URL, so this join
supports GitHub.com repository Sources only. An enterprise-hosted Source is
refused rather than matched by repository name alone.

Push path and commit-marker decisions use the canonical SCM exact
`revisionRange: {kind:'revisionRange', baseOid, headOid}` readers. The same flat
range is a comparison source. The file inventory compares those two
immutable endpoints, so an intermediate add followed by a revert is absent from
the net diff. Renames test both paths. Ordered path globs support `!` exclusions;
the last matching rule decides each path. An exclusion-only list starts with
all paths included. A complete known range with no included changed path may
skip. `[skip ci]` or `[skip cd]` suppresses only when every commit in the complete
exact push range contains a marker; the merge message alone never supplies that
proof. Commit pages must echo the exact endpoints and attest complete history,
including the native total head-not-base count independent of page size. The
controller requires all of those commits before skipping. Native history also
reports equal, forward or diverged graph relation; only forward is a newer count.
Unavailable, partial, shallow or mismatched file/commit evidence deploys normally.
These finite reads create no Session, fetch, queue or polling loop.

These development-source owners are under integration validation. Owner tests
do not establish a completed loaded GitHub-to-native deployment journey or the
pending slot's authenticated ordering and settlement/reconnect consumer. Those
remain separate admission and runtime integration work at their existing owners.

Plugin runtime/data links retain their actual optional scalar installation
placement rather than fake own-server members. The own-server membership schema
remains nonempty and ordered. The scoped paged link-read transport exposes only
admitted Environment/link headers; normalized provider identity remains in private
link content. Linking preparation compares readable opened content, not server
plaintext hashes or a provider uniqueness index. The server's authenticated
`POST /v1/deployments/targets/list` performs that finite header-only scope read
under current Source and Artifact admission and reports incomplete coverage.
Both admitted clients' provider-link preparation consumes those pages in the current
Account/Team owner scope and opens matching contribution/kind link Artifacts through
the canonical mode-aware reader. Equal provider Account/resource/environment tuples
return `provider_scope_already_linked` with the existing Source/Environment/link
destination before creating private content or associating a new link. In the
development UI, Configure's Check uses the same comparison in the Project
Source's owner scope. An existing association offers to open the linked Environment.
Link repeats the comparison at write admission because the inventory can change
after Check. Requester keys and credential principals do not define that tuple. Incomplete coverage or
unreadable content refuses preparation without disclosing an existing destination;
replacing that same link skips its own prior tuple. Its link writer stores host,
plugin runtime and data identities in the same relational owner. Prepared Artifact
references still use that storage writer directly. This client-side comparison is
not a database uniqueness guarantee between concurrent preparations and does not
establish platform runtime readiness.

In development, a runtime target may also declare a create Action. The saved
Environment's platform editor reads that Action's fields and credential purpose;
the draft editor still prepares existing resources without creating them. Native
creation runs on the Environment controller through `deployments.targets.link`,
after admission into the existing encrypted Action operation record. Its original
request key prevents another native create, and the acknowledged provider identity
is retained before private Artifact publication or Home association. An incomplete
link returns that exact resource for an explicit association retry while the
Environment remains at that intent's expected revision. A later Environment write
supersedes that incomplete recovery; reopening Add platform offers a fresh choice
without rebasing or replaying the old intent. An unacknowledged native outcome
remains uncertain and is observed on its original controller; changing
future placement does not replay it elsewhere. Provider-console links use only a
destination supplied by the adapter. These development paths remain under integration
validation; real vendor tenants are release checks.

Environment-created Automations carry an optional qualified
`executionRecipe.deploymentEnvironment` reference in the existing V3 authoring
transport. Its Home, Source and Environment identity is admitted before the
nullable `Automation.deploymentEnvironmentId` relationship is stored; subsequent
edits cannot change or remove that relationship. Public definition, trigger,
assignment and manual-run mutations retain Account custody and also require
current Source management. Session-scoped deletion cleanup remains the Session
lifecycle owner's separate internal path.

Development-source preview definitions use this same saved relationship. An
optional non-content `previewRole` distinguishes `preview_admission` from
`preview_cleanup`; current Source management admits the role only on a live
standard template, and later definition edits cannot change the role. Workflow
content remains private. The Source-replacement retirement helper disables only
admission definitions and admits ordinary cleanup Workflow Runs within the
caller's transaction; a cleanup refusal rolls back that transaction. Actual
teardown remains normal Workflow and deployment Action execution, not a
server-side preview executor.

The Source writer invokes this helper only after a successful repository-change
revision CAS, before publication. Renaming, changing the default ref/subdirectory,
an identical repository write and a stale CAS do not retire previews. Expected
cleanup refusal is mapped to HTTP 409 `source_conflict` only after rollback;
the caller can restore the saved cleanup Workflow and retry the unchanged Source.

`deployments.environments.controller.set` changes admitted controller placement
and the Environment revision through the same transaction, then moves linked
Automations' future definition assignments through the existing assignment owner.
An independent Machine assignment cannot move them away from that controller.
Publication uses each Automation's actual creator Account; accepted Run assignment
snapshots remain unchanged. This changes no dispatched receipt and executes no
native effect.

Permanent controller revocation pauses the affected linked definitions while
retaining their explicit derived placement for later controller repair. Choosing
another controller moves that placement but preserves the paused state; it does
not resume execution or grant another Account access to the sealed recipe.
Ordinary Automation assignment removal retains its existing behavior. Frozen Run
settlement requires a nonempty complete assignment snapshot whose every Machine
is positively revoked; missing, live, offline or replaced Machines do not supply
that proof, and frozen assignments are never rewritten.

Cross-Account sealed-recipe execution and Machine activity retention still require
their existing custody/activity producers and composed validation.

New installation-signed receipt reservations capture `acceptedExecution` in
noncontent receipt metadata: the controller and optional builder Machine and
installation identities, plus the Environment revision read after the successful
reservation CAS. One server constructor projects the five nullable relational
facts; retries retain the original capture. It contains no grant, ciphertext or
private receipt-content copy. Historical unsigned storage records remain readable
without a capture and cannot authorize native children or settlement.

Native continuation must consume that receipt identity rather than today's
controller or builder pointer, while retaining current Source, installation,
Machine grant, resource, cancellation and receipt-state admission. Preparation
and review still use current placement. The capture producer is development
source under integration validation; Workflow-root currentness and native
builder consumers still need their corresponding migration, so capture alone
does not establish an in-flight continuity guarantee.

The existing ProjectSource is the Project identity, including when it has no
repository. Its public owner is one Account or Team, never an audience member
chosen by position. Legacy producer compatibility permits an omitted owner at
the schema boundary; the Source service must derive that legacy owner from the
creator Account and admit explicit ownership changes. Repository-only selection
returns a typed absence instead of inventing a repository selector.

Shared creation defaults are a separate mode-aware leaf keyed by that Source id,
not Source content or a viewer's Project organization row. The pure
`resolveDeploymentCreationDefaultsV1` resolves explicit values, shared Project
values, eligible owner-Account preferences, then built-ins; Team-owned Projects
skip Account preferences. Its public core covers build/controller placement,
release retention, preview placement and database mode, and backup destination,
schedule and retention preferences. A backup destination stores its contributed
identity, never its credentials or destination configuration. Omitted setup
preferences leave the corresponding domain's defaults intact; an explicit null
destination or schedule means off. Creation/first-configuration writers must
consume the reviewed result once; defaults do not rewrite configured Environments.
Producer-owned preview, backup and alert leaves and composed runtime validation
remain integration work. These are development contracts, not released settings
or a completed deployment journey.

`projects.deploymentDefaults.set` uses the existing Home Action carrier and
Source-keyed defaults transaction. GET/PUT
`/v1/projects/:id/deployment-defaults` return the canonical Artifact reference
and revision; clear retains the revision for subsequent CAS. Reads require
current Source access, writes require management, and Artifact mode/recipient
admission remains at the Artifact owner. Equal writes publish nothing and never
rewrite configured Environments.

The development `deployments.environments.list` read accepts Account-wide All,
an optional Source, and an exact `machineId`. The same owner admits the Home and
selected Machine, filters relational controller/build/edge/retained references
before paging, then applies current Source admission. The selected runtime-link
header supplies actual runtime membership; a controller or retained reference
alone does not establish that an app runs on that Machine. Environment headers
retain their Source/Home identities and labels use the canonical Artifact header.
Environment pages start with the newest generated IDs and continue toward older
IDs, so creating an Environment makes it visible on the first finite inventory
page without draining older pages.
Unreadable Environment/Source identities stay out of rows and cursors;
`coverage: 'partial'` records hidden matches. An empty partial page can continue
through an opaque position bound to the reader, Home and selectors. Existing
admitted-row ID cursors remain valid. This is a finite header read, not a private
Artifact-body census or an all-Project discovery loop.

`useDeploymentInventory` shares the Account-lifetime controller and push owner
with selected-Project reads. Collection and receipt-history hooks expose explicit
next/previous-page navigation through the existing cursor-keyed leases; no
consumer automatically drains continuations. Only the Environment's
`runtimeTargetLinkId` selects the runtime; missing or tombstoned links never fall
back to the first retained link. Retained custody headers do not demand private
TargetLink bodies when the selected page opens its Environment content.

The deployment catalog exposes two entry paths. A Store/catalog install uses
`deployments.publish.prepare` followed by `deployments.templates.instantiate`.
Deploying your own project uses `deployments.environments.create` with a
repository, stored or catalogApp definition, followed by `deployments.deploy`.
The unconsumed combined `deployments.publish` Action and its Workflow composer
are removed; each retained Action uses its existing review and execution owner.
Managed Machine enrollment supplies Docker/Compose prerequisites. Environment
creation and target linking retain their existing managed-retention offers.

Historical accepted Workflow snapshots retain their original parent and exact
child consent as opaque data. Run reads, cancellation and recovery use the
existing Run owner; removing the parent from the live Action catalog does not
register or execute it again. Combined Setup still uses the existing generic
Workflow storage and requester authority.

Prepare carries an exact Source revision, credential-free repository identity,
immutable base commit and path-free workspace key. Its `deploymentPrepare`
executor callback receives authenticated Home/Account context and runs on the
admitted workspace daemon. Optional Environment scope must belong to that
Source; a Project without an Environment remains valid. Handoff returns an exact
Session/child-operation reference or typed partial/conflict/refusal, never a
claim that source preparation or merge completed. P60 owns the Session/SCM/Forge
producer. The current CLI handoff resolves the workspace key through the existing
Account workspace owner, rechecks Source/repository/base commit and optional
Environment/link revisions, then requests an ordinary new Session with a
value-free preparation brief. An optional exact `sessionRef` instead sends that
brief through ordinary `session.message.send` admission in the same Home;
Prepare does not spawn a replacement when that admission is held or its outcome
is unknown. Optional `importFrom` contains only a tool name and configuration
paths for that Session to inspect, never inline configuration or secret values.
These references do not grant permission to read or change external resources.
Receiver workspace and Source reads use the
factory's existing signed-root-aware admission ports, not a retained Bearer-token
shortcut. Later SCM, Forge and deployment effects keep their
own admission. If the ordinary Session Action requires approval, Prepare forwards
that existing approval deferral with its original Artifact and child Action id;
it neither treats pending review as a failed Session nor invents an operation ref.
Session-origin or Workflow-origin handoff currently refuses when
the canonical source signer cannot provide the child Session's authority; it
does not borrow ambient daemon credentials. Both Actions retain default agent Ask and explicit-person direct
confirmation; no later child-action waiver is implied. Registration and these
installation seams are not a complete Publish or Prepare journey.

`deployments.health.read`, `deployments.drift.read` and `deployments.logs.read`
are safe read Actions with configurable default no-approval policy and admitted
Environment scope. Their exact receipt/link/Machine/installation selectors route
to the selected native Machine, not a server-storage endpoint or first-Machine
fallback. Health/drift/runtime logs carry the canonical stable service identity;
build logs select the build Machine without inventing a runtime service. Health
and drift expose explicit unknown/stale evidence, not fresh probes or repairs.
Build/runtime log front doors reuse the native source-bound cursor/result and
the host-owned byte budget; unavailable redaction remains explicit. The existing
encrypted Action envelope and signed Home binding carry only the exact read's
noncontent record and installation references, drift revision or log kind.
The receiving daemon compares that projection with the opened input; private
service names remain sealed. Each signed preparation read rechecks current
Source authority and the exact Environment, receipt, link and Artifact reference.
Health/drift require the current active own-server member; retained log reads do
not substitute today's builder for the receipt's captured native occurrence.
P41 owns
the actual native projections, currentness and redacted log producers. These
registrations and read-transport seams do not establish those producers' runtime
availability.

Environment-scoped Action confirmation uses one admitted metadata loader across
CLI, daemon and UI. Policy is re-read at dispatch and approval replay rather
than copied into an Environment. The policy owner can inherit a preview child's
per-Action preference from its admitted template while keeping effects scoped to
the child. The shared scope resolver consumes the server-admitted
`previewTemplateEnvironmentId`; it does not repeat repository admission or copy
a waiver into the child. The neutral PR lifecycle/current-head producer remains
separate from this policy-scope resolution.

The optional own-server migration configuration is retained in the immutable
review basis and data-only native review. The native migration consumer uses
P41 commands and P45 verified pre-migration backup. The host opens the configured
destination through its installed read-only Action and resolves the literal database
through P42. It retains the verified backup capture and advances the receipt CAS
before recording or running the migration. Missing backup operands or a serving
generation return `backup_required` before the migration command. Explicit backup
opt-out and a pending check reporting no work do not acquire backup operands. Public restore uses
the native restore owner; an unavailable capture or restore is an explicit
failure and never permission for code-only recovery.

In development source, `deployments.backups.test` proves destination write/read/delete
access through the same pinned native runner and credential custody. It writes a
nonsecret probe, verifies the exact snapshot's payload checksum and length, then
forgets only that snapshot. Probe snapshots omit Environment backup tags. Test
never runs Prune; unreferenced chunks remain for ordinary Prune. Failure evidence
retains the known probe identity and whether cleanup completed, failed or remains
unknown. Test does not prove durability or restore integrity.

Development-source backup metadata has one Protocol codec for source selection,
retention and normalized native manifests; deployment-protocol consumes that codec
for the Environment backup leaf. The manifest binds repository, snapshot/tree, source and configuration
revision; it is not a separate backup store. Source IDs remain unchanged in
configuration and operation receipts. At the native tag boundary, lossless IDs
keep their existing `src:` tags; IDs containing commas or trailing whitespace use
percent-encoded `src-v1:` tags because the pinned
[Restic parser splits commas and trims whitespace](https://github.com/restic/restic/blob/v0.19.1/internal/data/tag_list.go).
The manifest owner reads both forms for run, inventory, verification and restore.
Existing tags and retention groups are preserved; matching readers and writers
reload together before writing the encoded form. The semantic run owner consumes
native process results and verifies the exact snapshot, tree and payload
checksum before returning verified manifests, retaining known snapshot identities
on failure. Public `deployments.backups.inventory`, `deployments.backups.run`,
`deployments.backups.verify` and `deployments.backups.prune` consume the same
configured destination opener and native runner. Their shared input builder names
the exact Environment, serving deployment, target installation and configuration
revision. A managed database uses its exact target link when it has no serving
receipt. In 0.3 development, an API credential also needs a grant for the Action
and target. Home binds the same exact native Backup or Restore admission as for
a signed caller. If an approval is required, the person decides it in Happier.
Inventory asks restic for that Environment's
owned snapshots and reads matching retained operation evidence at an exact target
lookup; it never scans an Account's backup inventory. Missing retained capture
evidence is reported as unknown verification, and missing native size remains unknown.
Inventory admission follows Environment read access, including read-only Team viewers;
it returns backup metadata without contents or credentials. The daemon compares
the opened backup input's canonical digest and target projection with the signed
admission before invoking the native owner.
Run uses the producer-success-gated stream for logical database backups and the
named-volume adapter for volume copies. Volume sources name the logical Compose volume and a declared writer;
the native generation owner resolves the actual mount, stops its declared
writers, mounts that volume read-only for restic, and resumes those writers after
success, failure or cancellation. Verify reads the
exact snapshot, tree and payload checksum, optionally running repository integrity
checks; it never calls restore preparation, creates a safety backup, or stops writers.
For the managed MySQL 8.4 and MariaDB 11.8 services, Run dumps the configured
InnoDB schema through the app login. The native engine's backup guard uses the
service's container-admin access for the inventory and dump window. Run reports
typed refusals when that access, the app scope, or an object in the schema cannot
support online backup. The verified Run receipt records the engine family, version,
image and object inventory with the payload digest.

Restoring one of those captures creates a private service with fresh storage and
the original schema name. It uses a matching admitted image and schema-scoped
app login. Binary logging and event scheduling start disabled on the fresh
service. Restore reports the service and volume identities after verifying the
payload, objects, table checks and foreign keys through the app login. The
serving deployment keeps its bindings. A failed import can leave partial data
on its private target, so a retry prepares a new target.

Prune requires a matching successful verification from the existing operation owner
and the person's unchanged configured policy. Restic owns the configured keep
groups; Keep everything deletes nothing. Unsettled recovery captures and unresolved
restore preparations remain protected; an exact verified successful restore releases
its preparation's protection. Standalone preparation records are requester-scoped,
so another authorized member's prune can remove their source; confirmation then
fails visibly and the person prepares again. Deployment recovery references remain
protected through their existing Environment receipt owner. No schedule, retention default or backup
ledger is added. If capture or verification evidence expires with ordinary operation
retention, a new run and verification are required before destructive maintenance.
Development-source backup setup and retention editing use the controller Action
`deployments.backups.configure`. Its four intents are `test`, `save`,
`initializeAndSave` and `markNotNeeded`; each is admitted as a mutation. Setup
that does not require a source Machine can run before an Environment has a
deployment target. Generic Environment updates
cannot write backup configuration or retention.
The host resolves the installed destination and calls
`prepareDeploymentBackupConfigurationV1` to validate its nonsecret configuration,
source selection, ownership and credential-role identities and capture the current
occurrence. First setup resolves creation defaults through the Project defaults
owner; an unset retention policy means Keep everything, and no schedule is created
implicitly. Destination field labels and choices come from its descriptor's
`fieldHints`.
AnotherMachine setup consumes the Environment already read by Configure. Its
signed Configure admission derives `receiverMachineId` from the digested setup
input. Mint and each person-presented relay admit the requester's current
Machine use and the Environment owner's access to that receiver. Removing the
grant refuses the next start, restart or retry; reads of admitted work consume
the signed scope without repeating those checks. The selected runtime link's
sole member owns its data; the controller is not a fallback. With zero or several members, setup returns `source_unavailable`
before sender, credential custody or Machine Setup effects. The shared data
operand selector uses the same single-member owner for backup and restore.
Native multi-Machine backup and restore operands remain unavailable until an
admitted per-service placement fact exists.
Test acquires invocation-scoped credential material through the existing P42
owner and checks the selected repository with a write/read/delete probe. It does
not initialize a repository or persist configuration or bindings. Save requires
an existing repository; only `initializeAndSave` initializes one. For a missing
local destination, Test reports repository absence without creating directories.
Explicit initialization prepares the full repository directory as the daemon
before starting the pinned helper. Restic keeps its root identity for application
volume access and restore. After a local repository-writing command, the same
helper recursively returns only the selected repository to the daemon's host
UID and GID without following symlinks. This also repairs existing root-owned
repositories on their next backup. An unknown host identity skips ownership
repair with the structured native warning `backup_repository_ownership_unavailable`;
an ownership repair failure fails an otherwise successful command. SavedSecret
references remain on the canonical `deployments.bindings.set` writer with purpose
`backupDestination`, composed as a reviewed child after a successful probe. Home
receives prepared Artifact references and public metadata for the Environment
revision CAS, never credential values. A partial save or binding failure reports
the actual retained references and revisions without claiming readiness.
A refused Another Machine Setup names the reviewed receiver and Setup phase.
A lost acknowledgement preserves the existing incomplete Setup result so the
next reviewed attempt can reconcile the outcome.
`markNotNeeded` requires no configured destination or enabled backup Automation;
it does not remove remote repository data. Retention changes preserve capture
`configRevision`, so existing snapshot verification remains valid.
Environment copies do not inherit
the source's backup configuration or ownership. The private destination
materializer keeps the password file on the host but declares the read-only
Linux container target `/run/happier/backup/repository-password`, independent of
host path syntax. The native restore adapter consumes the same integrity read-back
owner while retaining its separate effectful restore lifecycle.

Restore preparation and settlement retain optional typed `steps` facts for safety
backup, stopping writers, restoring, starting writers and health. The semantic
restore owner emits each running/completed/failed/skipped fact at the native
effect; the existing Action operation pushes its `restore.<step>.<status>` phase.
`readDeploymentRestoreStepProgressV1` decodes that phase for presenters. Preparation
failures retain safe step facts in the existing failure details; partial and final
results retain the same facts alongside recovery evidence. Older retained receipts
may omit steps. This unreleased 0.3 change needs matching Protocol, daemon and UI
readers to reload together; no polling, second progress store or native call is added.

The same `deployments.backups.restore` prepare/confirm Action restores a selected
scheduled snapshot with `source.kind: 'repository'`, `source.backupOperationId`
and the exact `source.snapshotId` from inventory or history. The host selects that scoped successful
run receipt; callers never provide a manifest or native capture. Omitting
`source.backupOperationId` retains pre-migration receipt selection. Confirm must repeat
the preparation's exact operands. Retained run selection spans deployment
generations within the same Account, Home, Machine installation, Environment
and target link. Callers keep the active `deploymentId`; the receipt retains its
original generation, and restore targets the active native deployment.

New backup runs retain optional `restoreCaptures` with their original PostgreSQL
database or named-volume identity, source, configuration and repository, without credential values. Older
manifest-only runs remain readable. Their recovery deliberately targets the
current configured native PostgreSQL database and keeps the original manifest's
revision distinct from the current destination configuration. The canonical
producer's exact service `.dump` path identifies its custom-archive format.
Prepare verifies the repository ID, snapshot, tree and payload against that
manifest before safety backup or restoration. An unavailable receipt reports
`backup_required`; a different repository reports `backup_integrity_failed`.
Select the original repository configuration and retry when its credentials and
native source are available; the host never substitutes a different snapshot.

The installed daemon retains authored backup run, verification, prune and Restore
receipts in the operation owner's existing encrypted device-local receipt store,
partitioned by Home profile, installed custodian Account and Machine. Original
requester scope, input, manifests and `restoreCaptures` survive restart; the
target index is rebuilt from those authored records, never from current settings
or imported history. Successful recovery evidence is exempt from ordinary
operation-history age/count expiry. Read-only inventory/history results are
refreshable; these reads and destination probes retain ordinary history policy. Admission and terminal recovery
facts are written durably; log/progress revisions do not write receipt files.
A lost active operation becomes typed `action_outcome_unknown`, without replay.
Unreadable receipt storage refuses new recovery work before effects and reports
operation reads unavailable rather than claiming that no captures exist. This
development-source fix cannot reconstruct captures already lost before retention
was installed; it does not replace missing evidence with a surviving snapshot.
The existing local envelope and encryption purpose remain unchanged. A development
daemon with the older Open-only reader refuses this expanded history as unavailable;
load the current daemon to read it, without deleting or resetting receipt files.

The development-source `projects.readiness.read` Action composes selected Project
and Environment facts on demand, without a stored score or background polling.
The Project home Readiness widget binds the Project itself without a checkout.
Its explicit Environment picker borrows the Project's existing paged deployment
collection; selection and Refresh invoke one composite read while presented.
Read failures retain the Action owner's diagnostic code; explicit Refresh retries
the finite read without creating a Session.
The widget selects one Environment. The public Action also accepts a batch of
Environments belonging to its admitted controller; a mixed-controller batch is
refused at admission and does not route implicitly to other controllers.
Opening Fix opens the existing owner setup or editor without writing configuration
or creating a Session. Ask agent uses the configured Triage owner
with the exact Project, Environment and fact. Its existing Environment subject
retains this optional Readiness context in reference evidence and verifies the
Environment's Project membership before choosing Agent placement. Different
facts retain different handoff outcomes; opening the widget reads no handoff catalog.
Its controller reads the exact Environment membership and revision. Health and
Alerts borrow the same saved Workflow source configuration. A whole finite refresh
performs one Account source census for its selected Environments and borrows one
readonly notification channel catalog when destination inspection is needed;
neither is persisted as Readiness state. Current health coverage
comes from the admitted observer's retained Domain observations, including their
original timestamp and same-Machine or outside vantage. Native service health is
not evidence of saved check coverage. Secret readiness exposes only counts of current
required grants for the exact Environment and installations, never values. Backup health
comes only from the backup owner's exact scoped operation records: the last successful
backup and last verification result, with their recorded completion times. Failed
verification retains only its safe code and step on the existing operation result.

The Check-first deployment starter sets `observeHealthChecks: true` on the same
read. Its health verdict uses the observer's retained results for the current
saved trigger revision. A failed or degraded check needs attention. A missing
result is unavailable even when the check is configured. This read opens only
the selected Account checkpoints and starts no probe. Use a controller that
understands `observeHealthChecks` when running the updated starter. Existing
saved Workflows keep their authored blocks. Review and save the updated starter
before re-enabling a deployment health schedule that uses the older check.

When the caller selects only an Environment, its current runtime link supplies the
backup target through the shared data-target selector; an explicit target remains explicit.
Reading readiness or the daily digest never opens restic or acquires repository secrets.
No recorded backup reports `no_verified_backup_yet`; scheduled verification owns freshness.
The existing receipt query is daemon-local: a controller reports backup health as
`unavailable` for another target daemon until that owner exposes reachable recorded
facts. It never interprets inaccessible remote history as an empty backup history.
The result identifies each fact's owner and reports `ready`, `actionNeeded` or
`unavailable`. CI and security Source presence is projected by the selected repository
provider through the existing Forge CI and caller-scoped Triage owners; CI run results
and security finding counts do not decide source readiness. Saved alert destinations
are inspected by their own channel provider without sending a notification. Missing
owner projections remain explicitly unavailable. An older configuration's verified
backup does not establish current configured-source readiness. The backup owner
requires recorded verification for every currently configured source, without a
consumer-defined age threshold. Readiness does not mint another public admission or
acquire a separate credential. Backup starters use
the same public Actions and input builder. The daily digest reads selected Automations
through `workflow.trigger.list` and `workflow.run.summaries`, preserving native
next-due and actual started-run facts without a local scheduler.
Backup maintenance reads the current Environment at execution. A saved Nightly
schedule binds its Account, Home and stable Environment; it carries no copy of
the backup settings. Each occurrence resolves one current exact target through
the existing Environment reader; run, verification and maintenance use that same
capture, and maintenance takes its retention from the settings read with it.
A new deployment or changed backup settings, whoever saves them, need no change
to the trigger. `deployments.backups.configure` is where a new place or retention
is approved. Changing the bound identity or the schedule itself requires fresh
automatic approval. Without a current target, the occurrence reports unavailable
and has no backup effects. Environment-changing Actions, including restore, retain their
revision checks; explicit restore and drill source captures stay exact.
After Configure returns a captured nonnull `review.creationDefaults.backupSchedule`,
the UI or agent adds it through the existing public `workflow.trigger.add` Action.
Configure does not create a schedule implicitly. A failed follow-up retries only
schedule creation; the configured backup remains visible without a schedule.
Failed backup runs remain in the existing operation history, projected by
`projectDeploymentBackupHistory` through `deployments.backups.history` with their
terminal state, safe error code and step. Backups failure notices consume those
facts; an enabled schedule alone does not establish that its last backup succeeded.

In 0.3 development, one service that isn't running doesn't cost the others their
backup. `runDeploymentBackupV1` leaves out a source whose native producer reports
`backup_source_not_running` and names its service in `missingServices` on the
result, in the history and in the last backup. That covers a service a rollback
took out of what runs, whose volume and backup source stay, a stopped database
that is read through its own server, and a service that keeps restarting, read
from the engine's `restarting` state. A volume of a stopped service is still
backed up; one that a restarting service writes to is left out. Such a run succeeds but isn't a full backup: its notice stays
open and backup health reports `backup_incomplete`. Pruning stays safe, because
retention counts each source's snapshots separately. The run fails with
`backup_source_not_running` when nothing could be saved, or when the missing
source is the one a pre-migration backup or a restore's safety backup exists for
(`requiresSource`). A backup that fails on its Machine without a more exact cause
reports `backup_failed`, whose recovery never opens a deployment's log.

The development-source `workflow.trigger.list` Action also accepts a
`deploymentBackup` target, derived from the public backup-run input without the
Environment revision. Its existing owner resolves saved and inline Workflows,
including nested definitions and targets from saved or literal loop items, and matches actual bound backup-run Actions rather
than arbitrary input names. Returned sets include `missedSchedules` when enabled
saved schedule cursors are overdue and no actual Run has started at or after that
cursor. Disabled schedules and Automations are excluded. An unavailable private
source returns `source_unavailable`. This is an on-demand projection of existing
facts, with no grace period, timer, polling or new persistence.

The same package now exports `prepareDeploymentRestoreV1` and
`confirmDeploymentRestoreV1` as development-source semantic producers for an
admitted PostgreSQL custom-archive recovery. Prepare binds the exact repository
manifest and destination and takes a verified safety backup for meaningful
existing data. Confirm restores into an operation-owned database, checks
integrity before activation, preserves the incumbent under its recovery name,
and requires activated integrity and service health before `restored` with
`verified: true`. A service that was just started is waited for until its own
health check answers. A service that declares no health check only has to run:
the restore succeeds and its `health` step is recorded as `skipped`. If the amcheck extension is absent, an otherwise correct restore
activates with `verified: false` and the typed integrity-unavailable remedy below.
When Confirmation fails before changing the active database or volume, the
Receipt reports `notActivated`. Active data is unchanged. If writers still need
attention, the Receipt asks the person to check them. A rollback is not successful
restoration. The approved native
integration requires one P30-protected stage for the swap through verification
or proven undo and writer restart. Ordinary Stop is pending until that stage
settles; it does not start recovery commands under an already-aborted context.
A crash or force-stop is repaired at the next restore admission by observing
the exact operation-owned database names and undoing only a proven swap.
K-P42's retained loan remains owned until the stage ends. The prepare evidence
belongs in the existing Action receipt, not a prepared-token store.
The development-source P41 `executeOwnServerNativeRestore` adapter composes these
producers with P30's real restic/stream custody, exact-generation writer stop/start
and health observation. One P42 backup preparation spans both prepare and confirm;
the adapter passes the admitted job's forwarded signal and disposes it in `finally`
after native settlement. Standalone prepare and confirm calls own independent P42
preparations; confirmation receives fresh material rather than a disposed port.
The development-source public `deployments.backups.restore` Action exposes these
standalone phases as `mode: 'prepare'`, `mode: 'confirm'` and `mode: 'recover'`. All are effectful
Environment-scoped writes with their own default Ask policy; a person confirms
the irreversible operation, and scoped agent policy can explicitly allow it.

Managed PostgreSQL uses the same Backup and Restore Actions against one active
link and its current controller. Configure captures the repository password seal
for that installation. It includes the selected link ID when projecting that
database's Saved Secret references. Home spends the signed requester admission
to deliver the controller's repository and link-specific grants. The controller
opens those grants against its private bindings. Direct Backup and Restore use
the same endpoint and TLS policy as Workbench when the selected target declares
one, including Railway's `encrypted_unverified` declaration (D44). The
controller reads the server version reported on that connection when selecting
the PostgreSQL client image for a dump or restore. It passes the database password
through stdin to a private file on the helper's tmpfs.

Prepare records the verified repository source and names the destination.
Confirm checks the retained operands and the current Environment revision,
takes a verified safety backup, and runs transactional replacement on that same
database. If the safety backup fails, Confirm reports the typed failure before
replacement. Pause applications that write to the database before confirming.
The managed provider's writers are outside the controller's lifecycle.
The native import replaces objects listed in the archive. After a successful
import, Confirm returns `restored`; objects created after the snapshot can still
be present. When some login access differs from before the restore, it returns
`recoveryRequired` with `restore_snapshot_incomplete` and names the differences
in `accessNotRestored`.

A preparation's safety backup is itself a restore point: Inventory and Restore
read it from the retained preparation, with that preparation's operation as its
`backupOperationId`. It is never the last successful backup and never counts
towards backup health. Once the restore has settled, retention can prune it like
any other snapshot. A linked database's safety backup is taken at Confirm and is
not in that list.

Preparation selects `source: {kind: 'repository', snapshotId, backupOperationId?,
origin?}` or an opaque `source: {kind: 'upload', transferId}`, observes the
current destination, and takes the required safety backup before returning
nonsecret evidence in its existing Action operation. Confirmation names that
`prepareOperationId`; the installed host reads the succeeded preparation under
the same requester and Machine, checks that its operands match, and gives the
native lifecycle fresh P42 material. The existing operation runner rejoins repeat
confirmations for that preparation instead of swapping the database again.
If the daemon no longer retains the preparation, the caller must prepare again.
If a confirmation changes the prepared operands, start a new preparation rather
than reusing the rejected operation.
When volume activation and its automatic rollback both fail, the typed
`recoveryRequired` result includes a `recovery` Action reference for
`nextAction: 'restorePreviousVolume'`. Invoke that same Action with
`mode: 'recover'`, the failed restore's `operationId`, and its original target and
source operands. The scoped operation reader selects the exact preserved original
volume and running services; callers cannot supply native volume names. Recovery
uses the same Environment owner, Machine admission and default Ask as confirm,
without taking a fresh snapshot, reading backup credentials or reopening an upload.
It reuses native activation and health checks, publishes the original volume
binding on the serving generation, and returns `rolledBack` with the original
failure evidence, or `recoveryRequired` with both causes if recovery fails.
Follow the newly returned recovery reference after a failed recovery: its
operation retains the updated binding receipt even when health is unverified.
Recovery is admitted against the failed operation's recorded serving receipt and
revision. A later restore or deploy makes it `superseded`, with the newer
activation identified and no native changes. Historical receipts without this
activation reference remain readable but require `inspectStagingVolume` instead
of automatic recovery; a missing cause is not reconstructed. Database/SQLite inspection next actions remain
operator recovery instructions and do not advertise an automatic Action reference.
This is a development-source 0.3 contract: reload matching Home, CLI and client
sources before invoking the new mode; no released 0.2 restore input is migrated.
When that destination has meaningful data and its selected managed provisioner
supports a native snapshot, preparation also retains the provisioner's exact
snapshot offer when the admitted native launch has no remote Engine selector.
A remote Engine selector suppresses that offer with the typed review reason
`restore_snapshot_remote_engine`; ordinary restore remains available. This rule
uses the admitted launch selector and does not infer a remote host's enrolled
Machine identity. The current own-server runtime admits only its platform/PATH
environment and exposes no remote-selector input; setting an ambient Docker
selector does not select a remote Engine for this restore path. UI and agent
approval share coverage, billing source and
price when supplied, and observed running/stopped/unknown consistency. Snapshot
is selected by default for an eligible offer; a root-disk-only offer explicitly
excludes attached volumes and does not imply application quiescence. Confirmation
binds that retained offer as private `snapshotReview` and the selected `snapshot`
boolean; the clear admission projection omits the offer's native resource facts.
The existing signed child transport invokes the managed controller's qualified
snapshot role before native data replacement.

A failed, refused, unsupported or unknown snapshot stops the parent at its existing
`review_required` observation. Its receipt retains the typed snapshot outcome and
no data replacement begins. Repeating the same confirmation returns that held
outcome. Continuing changes only `snapshot` to `false` on the original public
input, goes through normal fresh approval, and resumes the same restore receipt;
other changed operands cannot reuse it. Successful or uncertain cloud effects
remain visible in the final result even when the person continues. Stop closes
the review; reopening Restore prepares a new review through the existing settings
entry. No second snapshot registry or continuation token is introduced.

The local-backup picker streams the chosen file through the existing encrypted
finite upload transport. The public restore input carries only its opaque
transfer ID. Uploaded PostgreSQL backups bind an exact service and database name;
the name is prefilled only from an actual retained capture or entered by the
person. Volume uploads choose a configured service and logical volume. Native
preparation validates the chosen destination and reports source format, byte
count and digest without publishing a daemon file path or inventing a backup
timestamp. The retained upload survives a held snapshot review under the finite
transfer owner's existing lifetime.

Standalone restore shares the rollback path's serving-generation runtime and
restore producers, and leaves deployment receipts and the active code pointer
unchanged. Its signed native admission admits the Source/deployer once and scopes
capture/current-generation reads and installed-secret acquisition to that job.
When the admitted PostgreSQL service is down, Prepare returns
`restore_destination_not_running` before it can back up or replace the data.
For a supported database, the App offers the existing cross-Environment copy,
which reads the recorded backup and writes to the copy's running database.
The source service and its storage are left in place.
PostgreSQL integrity uses the engine's `pg_amcheck` default corruption checks
when the amcheck extension is already installed. An own-server custom archive
restore into a destination that already uses amcheck installs amcheck on the fresh
staging database using the native administration connection before importing.
PostgreSQL imports the archive under the restricted staging role and skips only
the comment on the administrator-owned amcheck extension. Comments on application
objects restore from the archive. The integrity check's supported object scope
is documented by [PostgreSQL](https://www.postgresql.org/docs/15/app-pgamcheck.html).
A restore into an existing database takes no access rights from the backup: before
activation every login gets what it has in the replaced database, including
rights taken from `PUBLIC` and default privileges. `packages/databases`
`postgresql/accessRights.ts` owns that rule for a linked database too. Objects of the
two databases are matched by kind, schema and name, functions also by argument types.
The restricted staging role stays the owner. Only the login that owned the replaced
database may act as that owner; when an administrator owns the database but no table in
it (an extension's don't count), the only ordinary login that owned anything there. `evidence.accessNotRestored` names every other
former owner, tables whose row level security or row policies differ, and every right
the database refused. The settings saved for the replaced database (`ALTER DATABASE ... SET`,
such as `search_path`, and `ALTER ROLE ... IN DATABASE ... SET`) are in no backup, so they come along
the same way and a refused one is named there too. A linked database is restored in place and keeps its own.
A restore keeps the database or volume it replaced: writes made after the safety
backup exist nowhere else. `evidence.replacedCopy` names it. Preparing the next
restore of the same data reads the copies earlier restores left into
`prepared.earlierCopies`. The reviewed confirm input carries that stored list as
`earlierCopies`, so the App, an approval card and the CLI prompt name the same copies.
The confirmed restore may remove only those, after the database and every restarted
service report `healthy`.
`evidence.earlierCopies` names what stays and why. Nothing is planned, so nothing is
removed, for an automatic rollback, for the safety backup of an earlier restore, or
when no service runs. Happier marks a PostgreSQL copy with a comment on that database
(Environment, service, database, copy name and time); without a matching mark it is
never removed. A restored volume carries `happier.replaces` and `happier.restored-at`
with its Compose project label, so teardown lists every copy with the Environment's data. SQLite keeps its copy in the staging volume; restores
never delete it, teardown does.
An absent extension returns `kind: restored`, `verified: false`, and
`integrity: { kind: unavailable, reason: amcheck_extension_missing,
nextAction: installAmcheckAndRunIntegrityCheck }`; the top-level next action is
the same. A database administrator can install amcheck in the restored database
and run `pg_amcheck` separately. The restore page says so in one sentence beside
its success; there is nothing left to do. A login whose access differs afterwards
is named under the result's Details. An actual native integrity-check failure still
prevents activation or invokes the existing rollback path. Completed restores
retire their prepare receipt's temporary prune protection even when integrity
is unavailable. Normal retention still governs their backups. Data-safe Move
can offer an explicit human cutover review for the missing-amcheck result after
verifying the exact backup and observing the restored destination healthy. The
review shows the physical-integrity warning, and the restore stays
`verified: false`.
The matching Protocol, CLI and UI readers must reload together: the new strict
result arm is an unpublished 0.3 direct cut, with no migration or compatibility
adapter. The inspected clean `../0.2` deployment corridor at
`b4ed33827a0bbd1bb3afac7fd1b6833918e33e68` has no deployment restore contract.

The development PostgreSQL restore owner imports both uploads and repository
archives through an actual restricted login, preserving that non-superuser
object owner after activation. Successful import disables its login and removes
its password; restored `SECURITY DEFINER` objects never become administrator-owned.
Cancellation before retirement leaves the staged database and its restricted
LOGIN role for manual recovery. The result names `inspectStagingDatabase`;
inspect that operation's staged database and retire or remove its role as part
of recovery. Cancellation does not run a separate cleanup process or expire
the role automatically.
Pre-migration completion retains `ownServer.preMigrationBackup` in the existing
receipt Artifact through its existing compare-and-swap writer. The closed capture
contains the owned manifest, actual PostgreSQL database and custom-archive format,
backup configuration and repository locator, without credential material or file
paths. `restoreBackupId` is that manifest's `source.snapshot.snapshotId`.
`resolveDeploymentRestoreCaptureV1({environmentId,restoreBackupId,receipt,destination})`
selects the exact capture once at restore admission from an already-authorized,
opened receipt. Unknown or foreign snapshots return `backup_required`, mismatched
Environment/target facts return `stale_input`, and other target kinds return
`unsupported_action`. The admitted destination supplies current writer/data facts
and operation-owned restore names. The host binds the retained configuration to
P42's current credential acquisition; prepare and confirm retain the selected
repository rather than reading a newly configured destination. No history store
or per-step admission lookup is added. Scheduled backups have no completion writer
yet and are outside this reader's scope.
Only `restored` with `verified: true` may advance code recovery. In development
source, the public rollback Action now carries its ID-only `restoreBackupId`
through Home admission to the own-server executor. The first runtime member
reads the current receipt preceding this recovery through the existing ordered
receipt reader; it never searches older receipts for a usable backup. Native
admission observes the exact running generation's destination database and
writers, then `prepareOwnServerNativeRestore` resolves the ID once before its
factory acquires backup credentials. Prepare and confirm use that same capture.
Any database with content receives the parent's safety backup, including
schema-only data; the empty one a new PostgreSQL service creates doesn't, so a
copy can receive its first backup. The native image owner acquires the pinned restic runtime through its
existing image identity and private public-registry preparation. The image pin
carries the manifest and configuration digests of each platform, so no registry is
asked and only a missing image is pulled. A restic container for a local folder runs
with `--network none`; one for a remote destination keeps its network.
The existing recovery receipt records the database-restore step before code
activation. A missing capture, unknown/foreign ID, failed or uncertain restore
never enters code-only compensation. Other members consume the first member's
successful restore step. The failed receipt's recovery control consumes its
captured migration policy: restore-and-rollback includes the retained snapshot,
Ask offers restore-and-rollback when a capture exists, explicit code-only rollback
when a retained code target exists, or Cancel. The Inbox’s Needs you notice uses
the failed receipt's same code and backup and offers Keep and fix forward to
dismiss that notice. A newer failed rollout that needs a recovery choice reopens
the notice. Replays of the same or earlier receipts preserve the dismissal.
Automatic recovery requires the captured backup. Database recovery stays
available when the incumbent code is already active. The delta is ready for the next security batch; review
does not gate development or QA. DEP-21 still needs its loaded public recovery
journey. Automatic pre-migration rollback recovery remains PostgreSQL-only;
SQLite and uploaded imports remain incomplete.

Development-source named-volume restore uses a fresh staging volume and restic's
verified restore. The native owner admits a volume that is unreferenced by both
running and stopped services, then activates its logical-to-physical mapping
through P41's existing rendered-generation and receipt owner. Activation
recreates the services that use the restored volume and preserves the admitted
running and stopped service set. The restore reports verified only after the
native generation proof confirms that Docker mounted the restored volume at
every declared destination on those services. A stale mount fails activation and
uses the existing recovery path to return to the original volume.

The development-source `restore-drill` Workflow starter selects an existing
isolated Environment and keeps its volumes and sealed grants between runs. It
starts that Environment's current services, verifies the selected source
snapshot, prepares and confirms restore, and checks the restored data through the
restore owner's shared engine read operation. The selected target and statement
use ordered typed parameters. The installed backup or restore target executes
each Action under the Workflow's Home admission. Cleanup reads the current
service generations again and stops them after a definite success or failure.
A failed restore-and-check branch fails the Workflow after cleanup.
The starter uses an existing Environment and runs without an agent Session. Typed result rows,
completeness and
any diagnostic remain in the existing child result; incomplete output does not
claim a complete data comparison. The composed native drill and semantic host
integration remain under verification.
Exact-capture verification retains the original operation's repository and
configuration through the same restore/P42 credential owner. The current source
generation supplies native execution; its current backup configuration does not
retarget the selected historical snapshot. Run and prune continue to use current
configuration.
The retained configuration reopens the installed destination's nonsecret transport
through its ordinary Open Action. Local bind facts and SFTP host-key custody reach
P42 without adding fields to stored captures. The recorded repository locator wins
over Open's computed locator, including older root repositories whose capture has
a nonempty ownership prefix. Captured credential roles resolve the admitted source
Environment's current Saved Secret references at the next acquisition boundary.

Development-source stop-copy backups declare their exact admitted native service
IDs and retained Domain subjects on the existing Action operation before stop.
Confirmed resume withdraws those subjects. While that readable operation is
running, the existing health/Inbox projection presents the same open condition
as an Update with **Expected during backup**. After settlement or uncertain
observation, a still-down condition uses its ordinary attention policy. These
facts change neither health observations nor server-followed Machine presence.

The private `/v1/deployments/environments/:environmentId/backup` writer reuses
Source manage admission and the existing Environment/Artifact compare-and-swap.
For plain content it changes only the backup leaf; binding and template writes
preserve that leaf, and initial creation does not accept it. Ordinary Environment
updates preserve it except for the explicitly reviewed retention-only patch above. E2EE content
remains opaque to the server: the admitted client owns its content semantics,
while the server enforces the existing mode, envelope, authority and exact
Artifact-reference revision contract. There is no second credential or backup
status record at this storage boundary.

In current development source, standalone `deployments.backups.restore` selects
one `source`: a repository snapshot (`kind: 'repository'`, `snapshotId`, and
optional `backupOperationId` and `origin`) or a completed finite upload
(`kind: 'upload'`, `transferId`). Upload references are scoped to the requester
and destination Environment; callers never supply a daemon-local file path.
The optional `destination` selects a database or logical named volume. The
native SQLite path takes a consistent `VACUUM INTO` copy, checks the staged
database and restores it with the writers stopped. SQLite opens the live
database read-only for inspection and capture. On a writable service mount,
it can maintain WAL sidecars even after the last writer has closed. SQLite
remains unavailable in shipped runtimes until release automation publishes
and pins the helper image.

Cross-Environment copy uses the repository source's explicit `origin`. Home admits Manage
on both Environments once and binds the source capture to the signed root's
`deploymentId`. The read-only `copySourceRead` purpose consumes that admission
for the exact source Environment, Link, receipt and installed executor. Complete
capture routing selects only the original backup Saved Secret grant ciphertext;
incomplete routing returns `secret_missing` for binding preparation. The existing
backup materializer opens only the source capture's declared bindings. Nothing is relabeled
or re-bound. Copy executes on a source member that already holds those grants, or
on the person's own Machine that holds a copy seal of the source backup credential.
In current development source, the Data Move sheet checks the source backup
destination before offering the Move for review. A local restic repository can
be used when the source and destination are on the same Machine. A cross-Machine
Move needs a repository both Machines can reach.

A reviewed cross-Machine Data Move writes that copy seal as its first step through
`deployments.bindings.set` with `copyRestoreSeal: { machineId, installationId }`.
The daemon running the step opens the source's backup Saved Secrets with the
requester's custody and seals them to the destination installation's key with the
same seal owner as every other installation grant. Home never sees plaintext. Home
admits only a current installation of a Machine the requester's own Account holds
(`admitDeploymentCopyRestoreRecipientInTx`). It creates only the required backup uses
that installation does not yet hold (`readEnvironmentCopySourceRequiredUses`, shared
with `copySourceRead`) in the existing installation grant table. It never deletes or
rewrites a seal the installation already holds, so a source member, builder or
controller keeps its own custody. The source content,
captures and revision stay unchanged. The restore mint consumes the same recipient
decision for a copy that does not run on a source member. A destination on
another Machine never ran the backup, so its daemon's own operation store has no
record of it. The Move's restore steps therefore carry the Run's admitted backup
result as `source.backup`. Home's restore admission omits that field, and the
input digest binds it. The destination uses it only when its own store has no such
backup, and treats it as a pointer. The capture's configuration must equal the
source Environment's current backup configuration, read through the copy's admitted
source read. The repository must be the one that configuration opens. Either
mismatch refuses `stale_input` before any effect. The manifest is then read back
from the repository as for any restore. The seal is dropped by
the source's next credential write, a Saved Secret revision change or source
teardown. A Machine another Account holds never receives it. Ordinary restore
retains its same-Environment admission and generation rules.

The public copy consumer keeps the root Environment and Link as the destination;
`deploymentId`, `source.snapshotId` and optional `source.backupOperationId` select
the source capture. `source.origin` names its Environment and Link, while
`destination` names the destination service and database. The installed
executor must also serve the destination's existing native generation. Copy
uses the original capture receipt's operation for `copySourceRead`, including
a failed historical capture, rather than substituting the latest source deploy.
An existing destination database, including schema-only data, requires its own
configured backup. Copy's safety run uses that destination's ordinary bindings
and repository; the source purpose never writes a safety backup into the source
repository. A missing destination database needs no safety write. Copy creates
and verifies staging through the ordinary restore lifecycle; it does not change
either Environment's serving deployment pointer or the source database.
The current Data Move starter retains definitive refusals from snapshot
verification, restore preparation or confirmation, and destination health checks.
Before cutover, it offers **Resume source**. Completing the review restarts the
reviewed source writers and ends the Move without applying cutover.

Private export references can select `component: 'host'` or `'port'`; omitting
it retains the complete endpoint. These are projections of the same admitted
export and forward, including its actual Iroh route. Database credentials do
not enter the export: the app binds the database administrator's Saved Secret
through ordinary Environment bindings and assembles its connection URL in the
reviewed Compose definition.

The development Database page's Move remedy selects an already provisioned,
dedicated PostgreSQL Environment with backups configured on the source executor. It runs a fresh backup
and the public restore prepare/confirm journey before offering app changes.
The destination supplies a private export, its template's public username and
database name, and its administrator Saved Secret. The review replaces the
app's connection URL with host and port reference variables and the ordinary
bound password variable, removes the old local database service and its
dependencies, and saves definition and bindings in one Environment revision.
A connection variable that cannot be rewritten is refused with its variable
name. A failed preparation or stale revision applies neither half. Saving this
review changes desired configuration; the person then runs the ordinary Deploy
to apply it. The original service remains running until that Deploy.

A Receipt for `stateful_service_multi_machine` opens database recovery for the
Compose service named in the refusal. A supported PostgreSQL service opens the
same Move review. If the source still has several configured servers, the review
links to Servers and build and waits for a supported source before copying. The
managed alternative opens the existing Create or Link review. Existing managed
import restrictions still apply.

The Project deployment read controller opens Environment collection content and
visible history receipt content through the existing Account Artifact reader.
Compact Environment rows expose optional `backupConfigured`, derived from that
Environment's saved `content.backup`: a configuration is true; absence or
`{notNeeded:true}` is false. It does not require a backup run. Unreadable content
retains a readable header row with partial coverage and omits the fact; older
producers also omit it, so omission is unknown rather than false. The Store
consumes this fact through the shared Environment inventory, without settings,
a backup-history aggregate, or a per-Environment request.
The Environment list includes each row's latest receipt attempt
(id and state), which is distinct from the serving receipt selected by the
runtime link's `activeDeploymentId`. The visible Environment page and its current
receipt summaries share one deduplicated Artifact content batch per list. Only
the current receipt's header is projected; retained receipts and TargetLinks are
not fetched by the list. Environment and receipt reads enforce exact Artifact identity, version
and kind checks through their canonical content projections.

Current 0.3 development source also admits an Account-wide collection when
neither ProjectSource nor Machine is selected. `useDeploymentInventory` shares
the Project read controller's Account lifetime, push invalidation and cursor
leases; it does not enumerate Projects. Each page retains the server's partial
coverage and continuation and carries the selected runtime link's membership
alongside its Environment/Project/Home identity. A Machine filter retains the
native role-reference selection: controller, builder and retained references
alone must not be presented as current runtime membership.

An unreadable final candidate advances through a server-encrypted cursor bound
to the Account, Home and filters, without disclosing its identity. Previously
issued admitted-row cursors remain readable. Opening a page never drains its
continuation automatically.

Selected details expose `runtimeTargetLink` from the shared controller. Only
`Environment.runtimeTargetLinkId` selects that live, attached link; a missing or
tombstoned selection yields no serving link. Retained predecessor headers remain
available for custody and version evidence and cannot become a serving fallback.

The rail's current-receipt steps come from the same private Artifact-header
batch. The receipt writer projects `DeploymentContentV1.steps` into that header
when creating or atomically updating the receipt. This remains Account-mode
private content; no steps or labels are added to server-visible metadata.
Older headers without that projection return `steps: null` (unknown), while an
explicit empty array means the prepared receipt has no recorded steps yet.

The UI data callbacks can prepare new Environment content and a rollback
candidate through the ordinary Artifact Actions. Rollback preserves the
selected receipt's immutable source/images, clears its old review and outcomes,
and re-reads current Environment/link revisions before ordinary native review.
Its shorthand also retains an explicitly selected `restoreBackupId` on that
same rollback Action; omitting it keeps the code-only path. Supplying it selects
the current receipt's recorded pre-migration backup; scheduled backups and
arbitrary snapshot IDs are unavailable on this path.
The Deploy callback accepts Environment and target-link ids through the same
Action. The installed preparation hook resolves the selected repository ref and
native image provenance, creates a fresh candidate Artifact, then performs the
ordinary review and approval. Prepared callers retain their existing input;
storage still requires the complete prepared references and revisions. An
approved replay cannot turn ids-only intent into a newly reviewed candidate.
The current own-server producer requires one installed build/runtime Machine
and existing local immutable images; build-bearing definitions remain
unsupported until their native builder lands. This source wiring remains under
integration validation and does not establish a complete page or loaded-runtime
deployment flow.

The development native Caddy producers are separate from Domain persistence and
teardown settlement. `cli-common/machineSetup/nativeCaddy` projects host setup
declarations and the existing firewall owner's exact private/public
exposures, then ensures the pinned persistent container against the explicitly
admitted Docker endpoint. The caller applies the setup/firewall plans once through
the existing interpreter before consuming that result. Route observation and
removal do not start or recreate the shared container.

For rootful Docker, the setup declarations also install
`/etc/tmpfiles.d/happier-caddy.conf`. Early boot recreates the root-owned admin
bind directory with mode `0750` and the daemon group before Docker restarts the
container. Retained routes and certificate data stay under `/var/lib/happier/caddy`.

On the dedicated daemon's rootless Docker engine, the seed and parent directory
are root-owned under `/var/lib/happier/caddy-rootless`. The dedicated daemon user
owns Caddy's private writable directories and admin socket through Docker's
namespace UID/GID `0:0`. Docker can see the durable admin bind source even if
RootlessKit's private `/run` was set up before the first Domain. Public ingress
still requires the Machine's Docker publication policy to permit the reviewed
ports.

Current 0.3 development Domain get/list headers optionally expose
`routedReplicas: { source: 'recordedTopology', count, replicas }`. Each replica
contains only its Machine, installation and container dial identity. The native
installation signs this snapshot from the successful Domain apply; the server
retains it in the existing captured-placement JSON and deduplicates identities
across desired public/private listeners. Verification retains the snapshot.
Start-first route switches do not update it, so it describes the last recorded
Domain apply rather than live membership, traffic or health. Missing snapshots
remain unknown; known empty snapshots yield zero. Provider Domains, removed
placements and tombstoned Domains expose no replica snapshot. Private addresses,
networks, ports and route material remain outside this projection.

These are development producers, not a complete installed Domain flow: the
authored Caddy setup/profile/private-binding caller is still missing. Tunnel
private-origin activation is not proof of public Cloudflare routing; consumed
usable-zone selection and connector activation remain required. Neither native route
configuration nor a storage admission acknowledges DNS/TLS/HTTP health.

The same native owner assembles public/private bindings from the admitted Caddy
recipe exposures and the selected private-network observation. Its listener
observation reads the owned Docker container and the live Caddy Unix admin
configuration, including actual published endpoints and attached networks. A
private-origin role requires the exact admitted private binding; plaintext or
disabled automatic HTTPS alone is not evidence of that role. Observation and
route effects share one Unix admin transport, not another probe or route store.

`machines/reachability/nativeCaddyRoutes` consumes already-admitted placement
facts and the installation key. Its Unix-socket transport activates, observes and
removes exact native IDs using Caddy's ETag preconditions; it does not replace the
whole configuration, modify DNS or issue credentials.
The sole byte owner is `deployments/targets/ownServer/caddyRouteMaterialization`.
That owner also materializes public TLS, exact-host redirects and certificate
policy. Native effects apply its exact tagged resources through the same admin
transport. Custom PEM and Basic Auth material remain finite host-private inputs,
not Domain metadata; managed certificates leave issuer selection to Caddy's
native automation policy: public names use public issuers, while localhost,
`.localhost` and IP addresses use its internal issuer.
`target.redirectTo` accepts a canonical Domain (HTTPS by default) or an explicit
HTTP/HTTPS URL with an optional path prefix. Destination userinfo, query and
fragment are refused by this codec; the incoming path and query are preserved.
Public edge routes use admitted private-origin endpoints; private replica routes
use native Compose replica DNS names and the Environment's admitted source ranges.
The native Compose owner uses Docker's short container-ID DNS alias when the
container name exceeds the 63-character DNS label limit. Discovery and rollout
consume the same name decision. Only the private listener's exact GET health
request has the Basic Auth exemption.

Tunnel/member origins keep automatic HTTPS disabled and produce no certificates
or HTTP-to-HTTPS redirects. Stock Caddy 2.10.2 fixture evidence covers custom
wildcard TLS, auth, redirects, private forwarding, restart and exact removal.
Actual public DNS/ACME issuance and renewal delivery remain release checks
requiring the external infrastructure; Happier adds no renewal scheduler.

A lost native acknowledgement is unsigned `unknown`, not success. The next
admission observes the same exact IDs rather than blindly replaying effects.
Only observed absence yields an installation-signed removal binding the Home,
Account, Environment, target link, Domain, Machine, installation, operation,
request, native server and route IDs. The teardown consumer verifies that proof
against its captured placement, expected route/listener and authenticated
installation key. The verifier derives IDs through the sole route codec rather
than asking the consumer to rebuild them. It then uses its
existing settlement writer. Public removal proves absence of all six owned
route, redirect, policy and certificate IDs; private removal proves its two
owned route IDs. Exported native producers alone do not certify the composed
Domain writer, secret delivery or complete teardown flow.

Removal reconstructs dynamic routing fields from the exact installed IDs, then
compares the codec's complete shape against captured Domain intent. It can
finish after workloads or secret grants disappear; changed hostname, path,
health or auth identities still conflict, and foreign/shared resources survive.

Start-first consumes the same owner's validated nonsecret local replica legs;
public edge/private-origin forwarding legs remain unchanged. The native switch
compares the installed incumbent replica set, then patches only the exact proxy
ID under its server ETag with every candidate replica and `n - 1` retries. Native
auth hashes and custom TLS material are neither reacquired nor rewritten. Equal
candidate material performs no write; a lost reply remains unknown, and P30 does
not retire the incumbent until every affected leg is active. Ordinary Compose
redeploys use the same switch with the observed incumbent proxy as the expected
value. They settle after the local replica legs point to the replacement, for both
direct ingress and the Cloudflare tunnel origin.

For start-first deployment, acknowledged route activation is the handoff to
Plan 30's existing exact-generation Docker stop/retirement owner. Docker uses
the incumbent's configured `stop_grace_period`/`StopTimeout`: it sends SIGTERM,
allows the application to finish in-flight requests, then kills at the deadline.
Happier does not observe retired-upstream request counts or add a separate drain
timer, retained upstream, shadow route, custom Caddy module or wake. A request
longer than the grace period may be cut; this is visible and the grace period is
configurable. Cancellation and an uncertain stop retain the existing native
lifecycle semantics rather than becoming a successful retirement.

The single `createNativeCaddyStartFirstRoutes({routes, legs})` adapter implements
Plan 30's native `switch({candidate, incumbent, signal})` port. Its admitted legs
come from the observed listener/placement/binding owner, while the native Compose
generation supplies each service's complete incumbent and candidate replica
names. `readDomainCaddyStartFirstLegs` at the existing Domain placement owner
enumerates the canonical inventory and opens exact captured content; callers do
not rebuild or independently filter that list. The adapter uses the same native
owner's `switchReplicas` operation above. Only all-leg `active` yields `switched`; native unknown, conflict,
unavailable or cancelled outcomes are returned without retiring the incumbent.
Every other outcome except `unknown` is a known refusal: the deployment fails with
the owner's reason, a start-first candidate is retired, and the normal rollback runs.
When a later leg is refused while the incumbent still runs, the adapter first puts the
earlier ones back; if that fails, the outcome is `unknown`. When the incumbent's
containers were replaced, the earlier legs stay on the new version. `unknown` settles as
`outcome_unknown`: containers stay as they are and nothing is rolled back.
An Environment with no affected route legs needs no Caddy work. Docker retirement
remains with Plan 30, not a second ingress adapter or Caddy writer.

The complete-list reader compares the existing desired-inventory revision
across every page. Differing revisions return a conflict without partial legs;
callers cannot interpret that result as an empty list. No second route store,
generation or retry loop is involved.

Historical characterization, not a completion gate: pinned Caddy 2.10.2 removed
the incumbent from `/reverse_proxy/upstreams` while a request was still open,
for both route and exact upstream-list PATCH. Its tagged
[handler cleanup](https://github.com/caddyserver/caddy/blob/v2.10.2/modules/caddyhttp/reverseproxy/reverseproxy.go#L361-L370)
removes old entries from the pool enumerated by the
[admin endpoint](https://github.com/caddyserver/caddy/blob/v2.10.2/modules/caddyhttp/reverseproxy/admin.go#L69-L97).
That observation motivated the approved Docker-grace design; it is no longer a
request-counter RED or a blocker on implementing start-first.

`deployments.cancel` requests Stop through the existing receipt transition.
Home checks the current Source/deployer admission and the expected receipt
revision, records `cancelRequestedAtMs`, and releases the Environment's effect
slot. It preserves protected member evidence and the last uniform release.
For an in-progress platform Deploy that retains a provider deployment ID
and declares a Cancel role, Home acknowledges the first committed Stop to
the captured controller. That controller invokes the admitted role once for
the exact provider deployment. A confirmed cancellation settles as
`cancelled`. A provider that has already finished settles as `succeeded`,
with the Stop timestamp retained. Typed provider refusals keep their cause.
Stop can still be recorded in Home when the controller cannot be reached.
Until a final provider result is known, the Receipt records `outcome_unknown`.

Repeating Stop returns the current Receipt without a further provider call.
The Stop does not resume queued/running stages. Receipt Observe can reconcile
the exact retained provider deployment if the result is unknown. Confirmed
success uses the admitted Link revision for serving publication. A Link
change after Stop or Observe starts, or a newer Receipt, prevents the older
attempt from becoming the uniform release.

The deployment read controller derives `memberVersions` from its already-opened
receipt window and current link installations. A newer unknown or unvisited
member does not erase the newest proving activation/restoration identity;
uncertainty remains visible separately. This adds no per-member read or persisted
version vector. Native uniform settlement requires every captured current
installation's final release proof, not merely a list of link members.

`projectDeploymentHealthAggregateV1` owns the active-runtime-plus-edge reduction.
Joining members are excluded, a Machine in both roles counts once, and Production
unknown coverage counts down. A current native observation of a running service
without a readiness check contributes unverified liveness. It clears a prior
runtime outage when all the affected services recover and leaves authoritative
health recovery pending until a check succeeds. Stops, starts and restarts use
the same Machine Services push. The observer owns cross-call currentness and
withdrawal and supplies the projector with the current admitted snapshot. The read controller carries this one strict aggregate
without another reducer. The development-only
`createDeploymentHealthAggregateLeaseV1` wraps that projector and the existing
semantic publication owner. Producers adopt complete admitted snapshots;
consumers check its currentness and retirement signal before using a retained
snapshot. Equal facts do not publish, and retired authority cannot revive.
The development native attachment now acquires its complete receipt-derived
service inventory after the local member row is acknowledged, then consumes the
existing Machine Services row pushes through this lease into one controller-owned
Environment C1 condition. This path can publish when the controller is also a
runtime member; unavailable remote members and edge coverage remain unknown.
It does not establish P50's separate-controller/private-probe coverage. C1 carries
condition-at-write history, not the current health authority.

Current native health uses the existing `machines.services.list` Resource with
an optional exact `environmentId` selector. Its owner narrows rows, Source
disclosure and push invalidations before delivery; omitted selection retains the
ordinary Machine page. Each native row carries normalized health, cached
freshness, a reason when available and the real timestamp of its adopted semantic
observation, plus the exact deployment/installation/service witness. Clock-only
native refreshes preserve row identity and publish nothing; an explicit Services
detail read still exposes the latest raw observation clock. Reading these rows
does not inspect native processes or disclose their private configuration.
For each list read, native disclosure resolves the candidate rows' distinct
Home aliases against one saved profile snapshot and authorizes the selected
Environment IDs as one set.

Saved watched-service checks use the existing Automation Event authoring and
materialization path. The plugin's setup opener carries the exact watched
subject; the monitoring Machine is selected independently. Configure returns a
source proposal, while the explicit Save writes its observation-only definition
through the existing Automation writer and publishes its enabled state to the
materialization owner. Before
Save, a saved-check read correctly reports `source_unavailable`: a successful
setup proposal alone is not a saved or enabled source. The Event declaration
supplies observation-only intent for both new and edited checks; no recipe,
execution assignment or separate health-check store is required.
The Account authoring owner enrolls observation-only health checks on the existing
health-status Event so the same Notice receives failure and recovery. Explicit
workflow Actions retain their selected failed, recovered or status Event.

Opening setup again carries the plugin's canonical source identity. The existing
Account Automation inventory and private-definition reader resolve that exact
Event source before Configure, retaining its checks and selected monitoring
Machine. An unavailable or ambiguous saved source stays unavailable instead of
opening an empty replacement draft; a subject with no saved source starts a new
draft through the same writer.

Presented Account Checks borrow the existing Automation private-definition page
instead of issuing a detail read for each row. The authored Automation name stays
on `native.name`; `definitionFacts.checks[]` carries the current check-kind `name`,
human `targetLabel`, saved `periodMs`, `checkId` and nullable `domainId`.
These facts exist before a first observation. Domain targets use current Domain
content and the same HTTP/certificate target builder as the probe; row labels omit
URL queries and fragments. Unknown definitions or target content stay unavailable.
The existing `lastResults` projection remains the last-result owner. Hiding the
read releases private-page demand and opened Account material; reopening uses the
ordinary currentness read before disclosing facts again.

In 0.3 development, presented Environment collections, Overview and full
receipt pages share one current health observation for each admitted Environment
and runtime target. The observation uses the existing Machine Services Resources
and fetches current edge evidence for edge-backed Environments. Pending edge
reads leave the previous aggregate in place when one exists. A saved Domain
check publishes the public result and each private member result as they arrive.
If a private request is still open when that check runs again, the observer
cancels it and reports unknown coverage. An unfinished request leaves the
Production failure count unchanged. Settled evidence continues through the same
Production health policy.

Collection rows and `detail.healthAggregate` receive the observation's same
aggregate. The detail `healthFeed` also exposes Service state, nullable
`observedAt`, reason and expected Stop evidence for active members. Record-only
consumers and Session receipt chips add zero health demand. A member installation
or Environment protection change rebinds current health. Hiding the last consumer
or retiring its Account releases the observation.
Historical receipt facts and L5's current URL/TLS remain separate projections.

Operations outcome links consume this existing Environment detail through
`useOperationsRunOutcome`. Receipt recovery requires its same Environment and
runtime target link; service recovery selects the same Machine and service id.
The model preserves the aggregate's recovery evidence and partial/unknown
coverage; it never promotes a successful operation or historical receipt health
to current recovery. Domain/certificate, setup and backup subjects without their
own matching health projection remain explicitly unavailable in this model.
Failure surfaces use `useInvestigateFailure` with their exact owner address and
the mounted Account's shared investigation owner; rendered placements belong
to the UI composition lane. The handoff derives a receipt/Environment controller,
its accepted Project Source folder (or managed default workspace), and the
ordinary New Session default Agent. Only ambiguous/unreachable placement or
missing Agent facts yield `placement_choice_required` candidates for an inline
choice; the owner never routes the person to Triage settings. These are
development-source contracts.

Failed Receipts and Environment Overview show a quiet reason and Retry while
their agent-action catalog is loading or unavailable. The Account investigation
owner supplies this state for the current subject and Controller, and Retry
uses the same catalog acquisition path.

In 0.3 development, Environment Overview can show the linked investigation
finding in place. The finding carries the agent's evidence and uncertainty and
opens the full Session. When the linked Session has an open proposal with
retained review facts, the outcome shows those effects with the shared Action
review. The approval link opens the existing decision page.

Environment `healthNotices` separately selects authenticated Home/Account C1
activity through the shell's existing Artifact acquisition. Optional typed
`environmentHealth` is the producer's condition-at-write aggregate, not a
current-health fallback. Empty notices or Services, unknown observations and
unavailable coverage never imply healthy or recovered. Loading and failed
delivery retain admitted facts without inventing newer observations. These
development-source hooks do not certify a loaded or rendered page.

Native workload observations supply the complete current service set to that
same projector. A newer healthy sibling or singleton probe cannot hide an
unhealthy service. Missing or unsupported service observations retain
`coverage_unavailable`; a proved outage and incomplete coverage can coexist on
one Machine without counting it twice. An omitted member observation withdraws
previous healthy coverage, while a newer complete service set removes retired
services. Observation timestamps and service ordering alone do not publish.
The supervisor's real desired Stop reaches these same rows and P40 evidence as
`expectedDown: 'stop'`. Actual stopped/down state remains visible, intentional
stops do not contribute to actionable outage counts, and Stop never proves
authoritative recovery. C1 presents the expected condition as an Update on its
existing identity; a genuine later failure or recovery retains its normal policy.
In 0.3 development source, a fresh native transition back to running clears that
stop intent, including an external restart. The systemd adapter treats an
inactive, unloaded (`LoadState=not-found`) unit as stopped; a confirmed Stop
settles its operation rather than retaining an uncertain receipt.

In 0.3 development source, the mounted Inbox explains an existing service-health
condition from an already-readable running stop, restart, deployment, backup or reboot operation.
Native control publishes its exact service and generation before dispatch;
reboot captures running services and retained Domain placements for the admitted
Machine installation. Domain explanations require the exact Environment, link
and Domain probe subject, and never cover certificate failures. Aggregate
Environment health retains its ordinary condition policy. Recreate rollout
dispatch publishes the admitted member services and retained Domain subjects
before activation, then withdraws them on the child phase acknowledgement.
An unavailable, reconnecting, uncertain, foreign-Account or settled operation
supplies no explanation. The existing row renders **Expected during backup**
(or the matching operation); it keeps the same condition and read state. This
presentation changes neither the health observation nor server-followed presence,
and creates no second notice or separate expectation record.

Cloudflare Pages Stop and remove deletes the entire linked project from a
Production link. The provider handler checks the captured project ID before it
deletes the project by name, then reads that name to confirm absence. A Preview
link selects a branch and refuses project deletion.

For a contributed target whose installed descriptor declares no teardown role,
the development teardown Action prepares the existing plain detach disposition.
Agents use the same compact intents as the UI: rollback names the Environment
and retained `deploymentId`; teardown names the Environment and `reason` (plus
the target link when selecting one). Both include `serverId`. The preparation
owner supplies artifact and revision operands. CLI input refusals preserve the
canonical schema's typed issue paths, including a missing field inside a union.
Its review says remote resources, data and costs remain; an unavailable descriptor
is a typed refusal rather than evidence that the role is absent. Home executes
the same manager-only unlink owner and returns its typed `detached: true` result.
It creates no cleanup receipt or provider-absence claim. Explicit Detach keeps
that behavior. Stop and remove requests Environment removal and refuses this
keep-running fallback with a typed missing fact and a remedy naming Detach and
provider-side deletion. The Delete/Unlink dialog consumes the target's declared
teardown capability and omits Stop and remove when the target cannot perform it.
Its Detach copy names the provider where the workload stays running. It cannot claim
that the workload stopped or the Environment was removed. Retained/data links
keep the disposition owner's existing inventory and revision rules.

The native teardown Action uses one receipt and the existing signed transition
writer. Its finite continuation observes the first unproved owned step before
dispatch and skips recorded proved steps. Retry on a native teardown receipt
invokes `deployments.teardown` through the same Action executor. While the daemon
retains that admitted invocation, it resumes the same operation and receipt with
the original signed request and resource retention choices, without preparing or
approving another teardown. A fresh observation may prove that the unproved step
still needs execution; an unknown observation remains an unproved removal.
Development own-server teardown accepts an Environment/target revision intent;
the Action placement owner routes an unprepared intent to the Machine, where
the installed host prepares its workload inventory before approval, including
Workflow execution. Prepared receipt operands retain Account placement. A local
single-member target, local or remote from the controller, uses source-independent
native acquisition, observes the
canonical project and retained candidate generations, and stops/removes their
verified containers with Docker's configured stop grace. After proving those
workloads absent, it awaits the release of private service and telemetry forwards
held only for the removed workloads, then removes networks labelled with each
exact owned project. A network still held by another endpoint leaves the step
unproved with its typed reason. Successful empty container and owned-network
inventory is an idempotent absence proof; an unavailable engine is not. Named data volumes remain
unless explicitly selected for data removal. Plain target teardown keeps
images available for rollback and leaves source files in place.
The approval review names the Project and addressed Machines. It uses the
serving Receipt for recorded services and named volumes, and the prepared
inventory for the disposition of selected volumes. Volumes outside that
selection stay. The review details do not change the removal plan.
Stop and remove supplies `removeEnvironment: true`. Its native proof also
requires the absence of private receipt and activation image tags belonging to
that Environment on the admitted runtime Machines. Shared image tags, parent
images, unselected volumes, backups and history stay. Home admits the existing
manager permission once and captures that disposition on the admitted receipt.
After native proof, the signed final transition invokes the canonical Environment
removal writer in the same transaction and returns `environmentRemoved: true`.
It never selects detach or starts another delete/unlink Action. Plain teardown
without that flag may retain the Environment; its successful receipt remains
usable by the existing explicit disposition Actions.
Deleted Environments remain readable as retained tombstones with `deletedAtMs`.
In 0.3 development, confirmed Environment deletion or teardown with
`environmentRemoved: true` also retires its open deployment approvals through
the Action executor's existing deleted-subject approval settlement. The executor
opens approval bodies on the client and matches both Home and Environment;
stop-only, deferred or failed removal leaves them open. Artifact failures use the
existing retirement warning and do not change a confirmed removal result.
Imported native projects and multi-member native targets still return
`unsupported_action` until their native custody/removal owner is available.
Preparation spends receipt-history reads and the Home-issued receipt candidate
bound to the same teardown root; Home and daemon must load the matching 0.3
development contracts. Storage continues to require a prepared receipt operand.
After an outcome-unknown cleanup and daemon replacement, the old receipt is
retained; a fresh approved teardown request observes native facts and completes
with its own receipt rather than borrowing the old operation's authority.
Workflow deployment mutations dispatch through the installed controller before
preparation and approval. For same-Account signed roots, the receiver restores
the Run caller, its permission ceiling and the selected approval policy from the
exact accepted invocation. An Account waiver cannot erase its Require decision.
A signed unattended Workflow whose requester and Machine custodian are the
same Account may request ordinary Account approval. That request identifies the
Run and leaves requester-specific consent to its existing owner. Across Accounts,
the existing deployment admission and Machine role still apply. An approved
Workflow step carries its own admitted receipt. An issued
Workflow root and admitted receipt retain their continuation custody while the
Run is paused for approval: the approved finite effect executes
before Workflow resume. Paused runs cannot issue fresh roots. Replay uses the
accepted Run's permission ceiling, while the existing installation signature
binds the prepared effect. Detached approval replay restores private content
custody from the deciding invocation's admitted requester, never from ordinary
daemon credentials. Cancelled or otherwise terminal runs cannot spend
that continuation.
The absence proof assumes native own-server workloads use only the canonical
Environment project name or a receipt-derived candidate project name. Imported
project names are excluded; another native naming producer would need to extend
the canonical inventory before its workloads could use this proof.
Neither schema acceptance nor a caller-supplied empty resource list certifies cleanup.

The development `DeploymentDomain` relation retains non-content route custody
and a private Artifact reference. Its capture JSON retains current desired and
unresolved native placements with their exact content references, installation
keys and accepted execution identity. Changing placement retains the previous
location until signed absence settles it; a new desired edge cannot erase old
edge custody. The Machine reference census reads these exact captures rather
than deriving destinations from retained secret grants. New native captures also
retain the selected Docker engine identity. Native acquisition compares that
identity before observing or changing routes; another configured engine's empty
Caddy cannot prove absence on the captured engine. Missing legacy identity is
incomplete custody, not successful cleanup.

Domain get/list also project installation-signed, last-observed Network facts
per captured Machine: installed Caddy TLS flags, published TCP ports with a closed
audience class (`loopback`, `privateNetwork`, `wildcard`, or `other`), and whether
the route has a local origin or peer fallback. A wildcard binding is not proof of
Internet reachability. The existing native
route owner produces these facts during add or explicit verify; settlement
retains them in capture JSON without a new query or polling loop. Missing facts
are `unavailable`, and `observedAtMs` remains the last semantic observation,
not a live reachability claim. Listener strings and addresses stay in the private
controller-to-target topology and encrypted Machine state; clients join audience
classes to their existing Machine network facts locally. The projection excludes
admin sockets, container and network identities, upstreams, certificates and credentials. Existing Source
admission governs disclosure through Domain get/list.
This address-free audience-category and port contract closes the E2EE disclosure
finding in [SEC-REVIEW-1102F](../.project/plans/2026-10-26-implementation/o-deploy/lanes/SEC-REVIEW-1102F.md)
and is approved by [SEC-REVIEW-1102G](../.project/plans/2026-10-26-implementation/o-deploy/lanes/SEC-REVIEW-1102G.md).

Accepted Domain work opens only its captured Domain, Environment and target-link
Artifact references through the existing Artifact owner and original requester
recipient envelope. It does not switch to the Machine custodian's Account key
or repeat the requester's Team ACL decision for those admitted reads. Existing
body revision retention serves an exact older body; unavailable historical
headers or recipient envelopes remain typed unavailable. There is no new header
snapshot, key store or invented old revision. Remove and native verification
need no mutable Environment metadata; activation consumes its admitted private
member snapshot and exact content references instead of newer heads.

In 0.3 development, the accepted add controller also reads facts for its exact
Domain capture through the existing secret-launch admission endpoint before
requesting a connector token. That facts-only request carries the installed
controller signature and the Domain effect, including its reviewed child proof
when invoked by a template. Home consumes the accepted Domain job and captured
target identity; it neither grants target secret use to the controller nor
repeats Source or Team admission. Home refusals retain their typed phase and
HTTP status through the Domain Action result.
Signed `verification_purpose` and `deployment_child_http` refusals retain the
phase as the required fact. The default explanation says Home refused a request
outside the approved Action's scope and asks the caller to report the Action ID
if it repeats. The projection exposes no operands or signed carrier content.
When no active Domain members can supply a route, the same typed failure names
`activeDomainMembers` and asks the caller to deploy the app on that Machine
before adding the Domain.

Unreleased 0.3 Domain native failures preserve the reported required fact and
remedy through operation settlement and public approval reads. When native
execution reports no more specific fact, the Domain recovery projector names
`nativeExecutionResult` and asks the caller to inspect native state before
retrying; this does not assert an unreported native step. Unavailable network
exposure similarly names `networkExposure`.
The shared recovery projection describes a native-execution `deployment_conflict`
as ambiguous running service generation and directs the person to Machine
services. Review-admission conflicts retain their fresh-review recovery.
Store's partial Domain result uses this same presentation owner to read its
retained Domain failure; a wrapper's generic recovery does not replace the
native required fact or authored remedy. Completed installation steps remain
in the partial result.
Own-server retained-service recovery accepts a single native Compose project
whose services come from different retained source folders, as when Compose
reuses an unchanged app container while adding a database. The existing source
custody reader proves each folder against its receipt before observation;
competing native projects remain a conflict.

Unreleased 0.3 public-listener Domain Add and Verify consume the finite DNS health
owner before signing the native observation. Draft preview resolves A and AAAA concurrently without
creating a Domain or requiring Caddy to be applied. Missing DNS reports `down`;
resolver failure reports `unknown`. When DNS resolves but the public Caddy
listener is absent or stopped, preview reports `unknown` with
`dns_public_listener_unavailable`. A configured public listener additionally
serves one exact temporary HTTP challenge through the native route owner, then
removes that challenge. This proves routing from the Machine's vantage, not
Internet reachability, TLS validity or application health. No DNS polling runs.
The native producer signs `warning` with the DNS evidence when applicable public
DNS is down or unknown; a successful public native route alone does not establish
DNS readiness. Private-origin observations, including Cloudflare Tunnel origins,
omit this public-listener proof and may settle active after native activation.
Home aggregates the signed states and retains the health owner's typed `cause`
(reason, vantage and available remedy) beside the display evidence;
membership readiness consumes the resulting Domain state. The semantic projection
consumes the same typed cause for saved Domains, retaining the historical finite
producer's JSON evidence only when no typed cause exists. Unknown DNS coverage
projects as unavailable with its original reason, without claiming failed
reachability.

Before public Caddy setup, the native port owner checks Docker publications and
host bind availability. On Linux, a denied privileged-port bind probe also reads
the existing listener inventory's kernel facts without process attribution.
A positive occupied-port observation returns `foreign_effect_conflict` with the
existing Tunnel-or-stop-the-other-proxy recovery before setup effects. It never
takes over a running listener. A port acquired after this finite check remains a
native-start failure with its reported recovery.

Recovery Add resolves ingress through the same Domain route-selection owner as
installation. It reads topology from the existing private Environment content;
no new selection is persisted on the Environment. A `cloudflareTunnel`
Environment requires a full named Domain selection in `content.ingress` before
admission, otherwise the Action returns `cloudflare_selection_required` and a
remedy. With no recorded ingress, the native placement owner permits one active
Machine's public Caddy route; several active Machines return
`domain_ingress_required` with a remedy. A named selection supplied by the caller
takes precedence.

The Environment Domains Add form is also the Store recovery entry. It consumes
the Cloudflare plugin's existing `cloudflare-named/selections-read` Action through
the UI Action executor. Omitted `zoneId` lists the configured account's zones;
only an HTTP 403 `zone_list_unavailable` exposes an explicit zone ID field.
The read owner authors the cause and remedy for missing credentials or Account
metadata, refused permissions, provider HTTP failures, network failures and
unreadable responses. The shared form displays that recovery, retaining the
provider status or sanitized Action cause in Details instead of replacing it
with a generic connection message. An HTTP 401 requires reconnecting the account;
it does not offer the missing-scope fallback. With a selected zone,
the same Action returns complete eligible tunnel selections. The form prefills
only a unique zone or tunnel, requires a person's explicit choice when there are
several, and writes the selected `content.ingress` without a second eligibility
or authority decision. The selected connection supplies the Account ID and the
plugin supplies its connector pin through the same Action output. Explicit
overrides appear under Advanced; connector discovery remains unavailable. Reads
happen on a person's press, with no polling. A form without recorded topology visibly offers
deployment topology or a named Cloudflare selection; native placement decides
whether deployment topology alone is sufficient.

A Domain header can expose the current operation address derived from its
existing private execution captures. The UI reads that exact controller
operation and shows settled failure details through the shared approval
technical-details component. A settled active or warning observation supersedes
the retained Add failure; the original operation address still identifies
placement custody. A failed or cancelled Remove permits another
review and retry without rewriting the Domain's desired state. Legacy or mixed
captures without an unambiguous controller address omit this projection.

In unreleased 0.3 source, the Caddy startup seed can transition between the exact
Happier public and private configurations through the reviewed Domain Apply.
Domain approval discloses this possible replacement. The file owner admits only
the desired bytes or the exact known predecessor digest and checks the captured
file again before activation. A custom seed remains `foreign_effect_conflict`
and requires reconciliation; it is not overwritten or deleted. Live routes and
certificate state remain in Caddy's separate persistent state.
A never-started owned container with the profile's exact public 80/443 bindings
can also be recreated for private ingress after a failed public start. Removing
publications from a running or previously exited public container, or changing
custom port bindings, requires separate reconciliation. A ready Caddy can serve
a private origin while retaining its existing public routes and publications.

In 0.3 development, Happier recognises its Caddy by the label it wrote, not by
image or address. An earlier image keeps running; when the container has to be
recreated for another reason, the current image is fetched before the old one
stops. A changed private address replaces the old publication once every joined
network answers and none has the old address. While a network is down or missing,
its publication stays.

The development prepared-content continuation lets the accepted add controller
commit private tunnel adoption and owned-DNS coordinates before its first native
dispatch. `createOwnServerDomainContentWriter` prepares the body with the existing
Artifact codec; Home updates that same Artifact and the Domain's desired capture
references in one admitted transaction. A stale capture or Artifact version
changes neither side. The header, Domain and Environment revisions, placement
identity and operation stay unchanged; retained predecessor captures keep their
original references. Subsequent acquisition or removal uses the committed body
reference rather than losing vendor provenance when native activation fails.
This continuation is not itself native activation or proof of provider cleanup.

Removal admission also captures `retireSharedTunnel` on every placement.
Plan 21 selects one shared tunnel per Environment, with its controller held on
that Environment; the Domain owner checks for another non-tombstoned Domain in
that scope once, before capturing the removal job. Removing rows still count as
consumers. Native removal consumes the captured boolean without inspecting
private provider content or recounting Domains. A replay retains its original
decision. Concurrent removals of the last two Domains may both retain the tunnel;
that visible leftover can be removed explicitly after both settle. There is no
new lock, store or native ownership decision.

The app sends Domain add, remove and verify intents to the Environment's
controller through the original Machine Action transport. That controller
observes native placements and supplies the admitted operation fields to Home;
the app never sends a public intent directly to the placement-required storage
route. Domain get/list remain Home reads. Controller refusals, such as a mismatched
target or unavailable native placement, retain their typed reason.

Before confirming native Domain Add, the controller asks the selected installed
Machines which Caddy placements need administrator setup. The review lists those
Machines and links the ones without administrator access to their Security
settings. The read-only child observes existing Caddy and Machine policy.
Domain Add prepares infrastructure only after admission.

In unreleased 0.3 source, Caddy setup preserves the elevation owner's typed
`native_protocol_invalid`, `native_check_unavailable`, `native_check_unsupported`
and `native_effect_failed` failures, optional closed native reason and existing
managed-CLI recovery. Domain presentation maps only proven administrator-policy
refusals to `machine_admin_access_required`; a generic denial does not establish
missing Admin Access. When a placement cannot capture its administrator setup,
the Domain controller preserves `admin_access_unavailable`. Both administrator
refusals retain the serving Machine ID in the closed native Domain failure.
The live result, retained operation, and approval read use that ID to show the
Machine's name and open its Security tab for Administrator access. The
operation address still names the controller that owns the operation. The
native `mode_none` and `not_preauthorized` causes distinguish an off policy
from unavailable passwordless access. When the Machine reports a typed
preauthorization issue, the failure retains the diagnosis and any console
remedy it supplied. The Machine's Administrator access settings present the
console guidance. Older failures can omit the Machine ID or the issue.
An uncertain native effect remains `outcome_unknown`.
Own-server preparation also preserves `plugin_exec_system_tool_unavailable`
with the closed Docker details `kind: 'systemToolUnavailable'`, `toolId: 'docker'`
and `remedy: 'install_on_machine_and_add_to_daemon_path'`. Recovery is to install
Docker Engine with Compose on that Machine, put `docker` on the daemon PATH and
allow the daemon user to access Docker. Missing executable evidence does not
establish an Engine, socket-permission or Compose-version failure.

In unreleased 0.3 source, the existing `docker-engine` recipe accepts
`{mode: 'rootless', daemonConfig: {}}` for the recommended sandbox setup.
It installs rootless prerequisites, enables linger and a user Docker service,
then selects Docker's native `rootless` context for the Happier user. Docker
clients consume that context's socket endpoint; they do not construct a socket
path. Explicit `DOCKER_HOST` or `DOCKER_CONTEXT` selections still override the
user's default. The recipe uses the packaged `dockerd-rootless-setuptool.sh`
when its rootless script and Docker CLI share a directory, otherwise Docker's
documented user installer at
`https://get.docker.com/rootless`. Existing system Docker services are preserved.
On hosts restricting unprivileged user namespaces, the same reviewed step loads
an AppArmor profile for the Happier user's downloaded RootlessKit executable.
The host needs systemd and subordinate UID/GID ranges for that user, as required
by Docker's installer. Installer failure stays on the recipe step for Retry.
`{mode: 'group', daemonConfig: {}}` selects the compatible group setup, which
grants close to administrator power; existing inputs without `mode` retain that setup.
Shared-daemon configuration belongs to the group variant only.

Docker Buildx is also a prerequisite for registry and build image preparation.
Native `imagetools inspect` establishes immutable registry image index, manifest,
configuration and platform provenance before approval. Older Docker 29 engines
can attach a repository digest to a local image without recording where it came
from. When the anonymous registry denies access or has no such image, approval
can use the exact local tag on its single proved platform. The local archive
provides the image identity without making a registry provenance claim. A selected
registry binding, a pinned digest or a request for multiple platforms still needs
registry proof. Bake runs only for services with a build definition.
`docker_buildx_not_installed` retains
`kind: 'systemToolUnavailable'`, `toolId: 'docker-buildx'` and
`remedy: 'install_docker_buildx_plugin_on_machine'`. Install Docker Buildx on the
image preparation Machine (`docker-buildx-plugin` with Docker Engine packages;
the observed Ubuntu distribution package is `docker-buildx`) and verify
`docker buildx version` works for the daemon user. Installing Engine and Compose
alone does not establish that this plugin is available.

In unreleased 0.3 source, the deployment review names required build platforms
without claiming that emulation is in use. The native image builder observes
support when Bake runs. An explicit BuildKit execution-platform refusal becomes
`build_platform_unsupported`; a generic executable-format error remains
`native_build_failed`, since application binaries can cause it too. The failure
keeps a closed cause and exit code without exposing private Bake output.
Recovery opens the recorded build Machine's Setup, where the existing Build
emulation recipe can be reviewed, or directs the person to choose a capable
build Machine in Environment Settings. Emulated builds are slower.

The development Domain add/remove/verify/get/list contracts share that owner.
Producer-signed observations update metadata only for semantic changes; equal
observations do not advance revision or publish. Remove intent alone does not
tombstone a Domain: every captured placement must supply verified native
absence. Legacy missing captures remain incomplete, never vacuous success.
`readDeploymentDomainInventoryInTx` uses the
current Source admission and the existing Environment transaction lock to read
every non-tombstoned Domain, including removing rows and predecessor or detached
target links. It opens no private content and has no list-page limit. An empty
result describes that transaction only; an Environment revision does not freeze
Domain membership across native work.

Target-only teardown retires Domains attached to the selected target link and
keeps Domains on predecessor links, even when the selected link was the last
runtime. These retained records preserve custody and remain individually
removable. They are unattached unless their target link is the Environment's
current runtime link; an unattached Domain cannot supply a serving or admin
address. Removing the whole Environment captures Domains on every target link.

The existing Stop and remove confirmation lists the Environment's Domains and
approves one teardown operation. Receipt admission uses this inventory to capture
Domain retirement through the existing Domain removal owner, with the same
operation, controller and request binding. Its native calls spend that admission
and check only that the admitted job remains active. The controller retires the
captured Domains before target cleanup; it does not issue another Domain Remove
Action or ask for another confirmation. Native target cleanup then disconnects
the canonical shared Caddy container from exact Compose-owned networks before
removing them, preserving Caddy, its primary network dependency and sibling
attachments. Verification accepts the retained primary network only after
observing that the owned Caddy container is its sole holder. Other running or
stopped container holders still prevent verified target removal, and retry
can settle an already-retired target from that same observation. A failed
retirement returns a typed partial result naming the Domain, required fact and
remedy, records a cleanup failure, and leaves the Environment present. Environment removal is the
last step of Stop and remove. A rejected or uncertain final removal returns a
typed `removeEnvironment` partial with the Environment identity, required fact
and remedy, preserving the original failure code. Only a committed removal
returns `environmentRemoved: true`; clients consume that signed result without
rereading the removed Environment. Signed teardown completion still refuses a
contradictory live Domain inventory with `deployment_conflict`.
Domain routing, credentials and native absence remain with the Domain owner.

The selected Environment ingress mode lives in protected content. Its explicit
edge Machine is only a non-content placement projection; an absent edge never
means Tunnel. The existing Environment CAS admits ingress edits and preserves
captured predecessor cleanup. Candidate preparation consumes the full private
mode, while edge route selection consumes observed native listeners and private
origins for every active member. A selector is not evidence that native
activation, the conditional usable-zone Tunnel default or live health wiring
has completed.

Native Domain discovery also carries `caddy.containerOrigins` through its
existing private topology contract. The one Caddy observer derives each
`{ serverId, networkName, service }` from the owned container's actual primary
network address and a matching live plain HTTP listener. It does not substitute
a host-published endpoint or assume container-name DNS on the default bridge.
The provider's native plan must select the admitted Domain server and consume
the same observed Caddy container/network. These finite endpoint facts neither
promise address stability after replacement nor prove connector activation,
firewall scope, public reachability or health; those remain their native owners'
responsibilities. Missing network/listener facts produce no container origin.

For a shared Tunnel, the existing Domain placement selector chooses one
`service` URL observed for the selected private Caddy server on every active
member. Its private `tunnelOrigin` topology carries that URL and each member's
Machine, installation, Caddy container, network and native server. The controller
forwards this selection unchanged through the existing child transport and
rejects a discovery reply for another Machine or installation before admission.
Missing or unequal endpoint facts return `required_fact_unavailable` for the
complete active set. Ordinary discovery also includes an exact Machine installation
whose incumbent receipt records a current release, even when a failed rollout
has left its TargetLink flag as joining. A joining installation without that
serving proof stays excluded. Admitted membership children consume their exact
desired installation set.
There is no reduced member set, per-Machine remote Tunnel configuration or
inferred Docker DNS name. Different observed addresses need a proven shared
native endpoint mapping before they can serve one global Tunnel configuration.
This selection does not configure or certify the provider or connector.

## SQLite read snapshots (0.3 development)

Plugin Data contract/get/query/UI-query reads, Session query/list/detail reads,
signed-credential Account currentness and login-status reads, request/job Home
configuration overlays, Account Settings
and encryption GETs, Artifact GET authorization/data reads, and the Account
changes feed use `inTx(..., { readOnly: true })`. The storage client owner in
`apps/server/sources/storage/prisma.ts` keeps one lazy, single-connection reader
beside the write pool and serializes deferred read transactions through the
existing `AsyncLock`. SQLite's `query_only` pragma rejects accidental writes;
Prisma owns each snapshot transaction and its commit/rollback, so internally
chunked relation reads share the same snapshot. The adapter reads `query_only`
once when starting a transaction and chooses `BEGIN DEFERRED` for that connection;
writes retain `BEGIN IMMEDIATE`. Snapshot transactions reuse the existing
database transaction execution/acquisition budgets. Database shutdown drains and
disconnects the reader. This preserves row/cursor and access snapshots without a
writer lock. Other database providers retain their existing
transaction path. Write transactions continue to use `inTx` and `afterTx`.
On PostgreSQL and MySQL, a read declared `singleStatementRead` runs without a
transaction at all; SQLite still serves it from this read snapshot.

Use this existing owner for genuine reads rather than the primary Prisma client:
a pending writer on that client can queue unrelated reads behind SQLite's busy
wait even while WAL readers could proceed. Keep snapshots limited to database
work; Artifact blob IO and upstream login eligibility checks remain outside.
The changes feed's post-page retention-floor recheck uses a separate fresh
snapshot, and signed credentials still recheck current Account revocation/status
after cryptographic verification. PAT last-use updates and all mutation paths
remain writable transactions.

Protected standalone snapshot-backed Session, SystemRecord, Discussion and private
Artifact reads capture admission, content, mode and key bindings together once.
The storage-owned `captureReadSnapshot` helper materializes captured facts after
closing that snapshot. A finite admitted read may finish after access changes;
the next request evaluates current authority. Socket delivery admits each new
event independently, so retained consumption demand cannot authorize later
protected deliveries after revocation. Lists return their captured corpus without
refreshing it from the write pool or substituting newly accessible rows. Supplied-transaction
read helpers remain in their caller's transaction, including mutation readbacks.
This is development-source behavior, not certification of a deployed runtime.

The existing SQLite busy-timeout owner supplies transaction acquisition and
execution defaults (30 seconds by default, with the existing one-second
transaction minimum). The retry budget permits two complete attempts plus the
first backoff. Explicit transaction environment overrides still take priority.
No database schema, migration, content format or client wire contract changes.

## PostgreSQL transaction deadlines (0.3 development)

For an explicitly configured Prisma pool with at least two connections, `inTx`
admits at most the pool size minus one interactive transactions at a time.
Read snapshots and writes share this process-local admission through the existing
`AsyncLock`. Excess attempts queue before acquiring a connection, leaving capacity
for direct Machine validation, RPC availability and presence queries (signed-credential
Account reads and other single-statement reads also use that capacity). Queueing
consumes the existing acquisition budget and respects the request deadline;
retry backoff starts after the attempt releases its admission permit. This does
not change pool size, Account lock ordering or isolation. An implicit pool size,
a single-connection pool and other database providers keep their existing paths.
Direct queries can still contend with one another; this reservation prevents
interactive transactions alone from occupying the entire configured pool.

In 0.3 development, `inTx` sets the PostgreSQL statement budget once at transaction
start, using the existing transaction-attempt budget after setup. Each transaction
issues exactly one `SET LOCAL statement_timeout`: the stricter of that budget and the
operator's `statement_timeout`. The server reads the operator value once, in its first
PostgreSQL transaction, so restart the server after changing `statement_timeout` in
`postgresql.conf`, `ALTER ROLE`/`ALTER DATABASE` or connection options. Later
statements keep the same SQL limit. Prisma still owns
the interactive transaction deadline, but an in-flight SQL statement or lock wait
may continue past it until that statement's fixed SQL budget expires. It then
settles as a timeout and releases the connection; no per-statement refresh or
query queue is added by `inTx`. A statement the budget cancels (SQLSTATE `57014`)
and a transaction Prisma expired (found by a query, batch query or commit) are
known rollbacks. PostgreSQL execution timeouts settle without replay; genuine
serialization conflicts retain the existing retry/backoff policy. This is distinct
from the containing request's deadline: retries never extend that deadline. Exhausted
known rollbacks remain retryable storage refusals; an earlier indeterminate
commit remains an unknown outcome. After-commit effects run only for the
successful attempt. Domain consumers such as Pending reuse this owner rather
than adding their own transaction retry loop.

## Managed Home owner provisioning boundary (0.3 development)

The current repository has no managed-host producer that creates a Home's first Account.
`provisionFreshAccountInTx` belongs to authentication admission—native, Key Challenge, OAuth,
and mTLS—and must not turn one of those signup paths into an owner election. The server-side
ownership contract is ready for a distinct trusted deployment producer, but this does not make
a managed-hosting journey available by itself.

A supported producer must run inside the trusted server deployment and compose Account
creation with
`apps/server/sources/app/home/governance/ownerAssignment.ts#claimHomeOwnerInTx` in the same
serializable database transaction. Initial assignment requires an explicit, existing active
Account and a Home with no active owner. The owner service also writes the target's
`AccountChange` refresh and the Home-governance invalidation in that transaction. If the
transaction fails later, Account creation, role assignment, and both refresh writes roll
back together.

The producer owns its existing provisioning-request identity and must resolve a retry to the
same Account before deciding anything about ownership. After an uncertain outcome it re-reads
that Account and the active owner in a fresh transaction: the same active Account already being
owner is recovery of the prior success; a different owner, an inactive Account, or a missing
Account is a refusal. With zero active owners it may call `claimHomeOwnerInTx` again. The
producer returns success only after commit and a canonical Account/Home-governance readback.

This boundary is deliberately not HTTP-accessible. Do not add a public bootstrap route, setup
bearer, first-signup election, second owner writer, scheduler, or provisioning ledger. An
out-of-process producer that cannot participate in the server transaction needs an explicitly
approved integration contract; the deployment-local `--claim-home-owner` command remains an
operator setup/recovery tool and is not a substitute for atomic managed provisioning.

Operators and owners reach the same transition through three adapters, all ending in
`claimHomeOwnerInTx`. Initial claims and claim-code redemption require zero active owners
(Teams Lane 01.02 AM-1, Home owner console plan §3.5):

- `happier-server --claim-home-owner=<accountId>` (deployment command; audit actor
  `deployment_command`). With `--recover-lost-owner`, the server command adds the named active
  Account as an owner even if the Home already has active owners. If the named Account is
  already an active owner, it returns `claimed` without a new role change or audit event.
  A development Stack runs initial claims and prints claim codes on its selected runtime and
  data with `hstack stack home <stack> claim-owner --account=<id>` or `print-claim-code`
  (`apps/stack/scripts/stack/stack_home_command.mjs`);
- the hosting desktop's hsetup task `relay.runtime.personal_home.claim_owner.v1`, which runs that
  command against the local Personal Home runtime (installed server binary, `server.env`) while the
  runtime keeps running (SQLite WAL), under the Personal Home data-operation lease so it never
  interleaves with a backup, restore, erase, relocation or update. Only hsetup registers it; the
  daemon does not advertise it;
- `POST /v1/home/governance/claim` (`home.governance.claim`), redeeming a one-time code minted on
  demand by `happier-server --print-home-claim-code`. The code is 32 random bytes, stored only as
  a SHA-256 in `SimpleCache` key `home.owner-claim-code.v1` (a new print replaces it), expires
  after 15 minutes, is spent in the claiming transaction (a refused claim rolls the spend back),
  and is rate-limited per address (`home.governance.claim`). Every refusal is the same
  `home_claim_refused` 403. The audit actor is the claiming Account with `via: 'claim_code'`.
  Holding a code proves the same deployment-level access as the command, so this is not a public
  bootstrap route: nothing is claimable until an operator prints a code.

## Services for the full Postgres/S3 recipe
1. **Postgres**
   - Owns persisted data in this recipe; light SQLite deployments use persistent local storage instead.
   - Configure via `DATABASE_URL`.

2. **Redis**
   - Optional for one `SERVER_ROLE=all` process. Startup pings Redis only when the Redis socket adapter is enabled.
   - Multi-replica API and split-worker deployments need `REDIS_URL` and `HAPPIER_SOCKET_ADAPTER=redis-streams`, plus load-balancer affinity for HTTP polling.

3. **S3-compatible storage**
   - Used for avatars and other uploaded assets.
   - Configure via `S3_HOST`, `S3_PORT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET`, `S3_PUBLIC_URL`, `S3_USE_SSL`.

## Self-host scaling and PostgreSQL poolers (0.3 development)

The [operator scaling guide](../apps/docs/content/docs/self-hosting/scaling.mdx)
owns the deployment settings. The default `all` role uses the in-memory
socket adapter unless explicitly configured for Redis Streams. SQLite or
PGlite and local files keep the single process self-contained. For a split
topology, Redis carries room fanout and cross-node discovery. API processes
commit current presence updates synchronously. A worker with the
`connection` role consumes released observations and deadline wakes.

Home-run Cloud sessions for plaintext Accounts require a single API process
in 0.3 development. Run the publisher and Session presence expiry in that
same process, without a separate `connection` worker for this Home. The API
process records publisher exit in Session presence.

Happier's PostgreSQL runtime uses Prisma 7 with `@prisma/adapter-pg` and
`pg`. `prismaDriverAdapters.ts` strips the Rust-engine `pgbouncer` and
statement-cache URL options and passes the pool configuration to Prisma.
Prisma creates and disposes the pool. Happier attaches checkout tracing and
pool statistics to that pool. Its queries use unnamed driver statements.
The runtime advisory locks in repeat scheduling, automation
admission and voice minting are transaction scoped. PostgreSQL transaction
framing, timeouts, tagging and query tuning use `BEGIN`, `SET TRANSACTION`,
`SET LOCAL` or `set_config(..., true)`. The primary application database
has no PostgreSQL notification listener. Interactive transactions retain a
backend until they end, so transaction pooling reduces idle connections but
cannot release a backend held by a long transaction.

The standard transaction-pooling recipe uses the `public` schema with no
`schema` URL parameter. The adapter sends an explicit `schema` parameter as
a startup `search_path` option, which ordinary PgBouncer configurations
reject. PostgreSQL migration runners choose `DIRECT_URL` when supplied and
use a direct connection for migration SQL, including session-level settings.
The hosted data-view connector's session guard runs against its separately
configured source database and does not inherit the server's `DATABASE_URL`.

## Shared-database QA servers (0.3 development)

Stack's shared-database preset points consumer servers at a privately provisioned
source-stack environment on their server host. `applySharedDatabaseSourceEnv`
projects that authority at launch: database, server at-rest secret, file storage,
and socket clustering. Consumers skip migrations against the shared database.

When the source selects `HAPPIER_SOCKET_ADAPTER=redis-streams` with a nonempty
`REDIS_URL`, consumers use the same adapter and Redis endpoint. Otherwise both
projected settings are cleared, including stale consumer values. Remote server
hosts need the current private source projection and authenticated network access
to that endpoint. Keep connection secrets in the private environment file; never
put them in command arguments or diagnostics. Reload consumers through Stack
after provisioning changes so running processes consume the new settings.

Sharing a database alone does not share Socket.IO fanout: in-memory adapters keep
Machine activity/presence ephemerals and updates inside each server process.
Servers connected to the same Redis Streams adapter scope fan those events out to
clients on other servers. In unreleased 0.3 development, repo-dev and `agent-qa-*`
stacks keep separate adapter scopes even when they share the database and Redis
endpoint; cross-stack presence and socket events no longer fan out between them. `SERVER_ROLE=all` continues to flush presence to the
database locally; selecting the adapter does not turn it into an API/worker split.

## Environment variables

### Server configuration registry (0.3 development)

The [server configuration registry](../apps/server/sources/config/serverConfigRegistry.ts)
declares setting names and aliases, types, defaults, whether a Home owner can
edit a setting, and when edits apply. It generates the
[published configuration reference](../apps/docs/content/docs/self-hosting/env.mdx#configuration-reference).

A nonblank environment value supplied by the deployment takes precedence over
a saved Home setting. If no value is supplied, the reader uses the registry
default where one is declared. Bootstrap settings are read-only in
**Home settings**. Settings marked live apply through the runtime overlay.
Settings marked for restart use the values applied at server startup until the
next restart. Invalid or unreadable saved values are skipped during startup.
Secret rows expose whether a value is set.

**Required for the full Postgres/S3 recipe**
- `DATABASE_URL`: Postgres connection string.
- `HANDY_MASTER_SECRET`: legacy auth-token signer and server-side ciphertext key; retain it while old tokens and rows remain.
- `HAPPIER_SERVER_AUTH_KEYRING`: JSON object with `active: { id, secret }` and
  optional `previous: [{ id, secret }]`, supplied from a secret manager for new
  signed auth tokens. Keep previous keys while their tokens remain valid.
- `HAPPIER_SERVER_STORAGE_KEYRING`: JSON object with `active: { id, secret }` and
  optional `previous: [{ id, secret }]`, supplied from a secret manager for new
  server-side sealed writes. Retain every previous storage key for reads of
  existing ciphertext.
- `S3_HOST`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET`, `S3_PUBLIC_URL`: object storage config.

If the public S3 bucket is missing, denies access, or cannot be reached, the
Home still starts with sign-in, API and Sessions available. Check the public
S3 startup warning or `capabilities.server.fileStorage` in `/v1/features`. An
invalid configuration reports the setting name. Correct the reported issue
and restart the Home.

**Common**
- `PORT`: API server port (default `3005`).
- `METRICS_ENABLED`: set to `false` to disable metrics server.
- `METRICS_PORT`: metrics server port (default `9090`).
- `S3_PORT`: optional S3 port.
- `S3_USE_SSL`: `true`/`false` (default `true`).
- `S3_PUBLIC_READ_ACL`: `true` uploads each public file with a `public-read` object ACL, for S3 services
  without bucket policies (OVHcloud). Default `false`; AWS buckets with ACLs disabled reject it.

**Development 0.3 private file storage**
- `S3_PRIVATE_BUCKET`: a separate provisioned S3 bucket for binary Artifact bytes and new Account Pet assets,
  using the existing S3 connection and credentials. It must differ from the public
  `S3_BUCKET` and have no anonymous-access policy. The server does not change bucket
  policies or fall back to the public bucket. Only an explicit `NoSuchBucketPolicy`
  answer counts as "no policy"; a service that cannot report its policy
  (`NotImplemented`, such as OVHcloud) is refused, because ACLs could still grant
  anonymous reads. Admission then writes a probe object under
  `.happier-privacy-probe/`, makes one unsigned path-style GET for it at `S3_HOST`,
  admits the bucket only on 401/403 and deletes the probe; a readable object, a
  redirect or a failed request refuses it. The probe is deleted by the version id its
  write returned, and leftover probe objects (every version and delete marker) are
  removed at the next start. Every private write sets `x-amz-acl: private`, unless the probe write
  showed the bucket has ACLs disabled (`AccessControlListNotSupported`); objects
  written earlier keep their own ACL and need an operator audit. The check runs at startup only: making the bucket public
  later exposes its objects until the next restart, which then refuses it. Binary Artifact uploads return
  HTTP 503 with `private_storage_unavailable` when the private store is unavailable.
  The reason `s3_private_bucket_missing` identifies an unset or blank bucket.
- Pets imported to local storage keep their private disk paths. Keep the
  original private files volume attached when switching to S3 so the Home can
  read and erase those Pets.
- The local files backend defaults to the existing private-files directory,
  separate from the public file root. Its development guard resolves both roots
  and refuses private IO when either contains the other, including symlinked
  overlaps. The regression GREEN remains blocked by an unrelated Action-catalog
  collection error; this is source behavior, not deployment certification.
  Neither backend issues a public URL for these bytes.

**Optional browser-hosted plugin Artifacts**
- `HAPPIER_PLUGIN_UI_ARTIFACT_BROWSER_ORIGIN`: opt in to browser Artifact delivery with a dedicated HTTPS origin. Leave it unset to keep browser Artifact hosting unavailable; desktop/native Artifact delivery is independent.
- The Artifact origin must differ from both the effective web-app origin and `HAPPIER_PUBLIC_SERVER_URL`. The server fails closed if either configured origin aliases it.
- The deployment operator must provision DNS, TLS, and a dedicated path-restricted virtual host that forwards only the `/v1/plugins/availability/ui-artifacts/browser/` route prefix to the existing API service. Preserve the trusted request host/protocol projection so the server can validate the Artifact origin. This repository does not provision that host or start a second static server.
- Browser Preview uses this delivery path only for online plaintext Accounts; E2EE Accounts receive the typed unavailable result.

**Optional integrations**
- Discord Linked Roles (0.3 development). Set `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, and `DISCORD_REDIRECT_URL` on the server that holds the supporter records. The redirect must be the registered HTTPS URL ending in `/v1/supporter/discord/callback`. Set the app's Linked Roles Verification URL to the same server's `/v1/supporter/discord/start`. With any setting absent, the server omits the Discord endpoints.
  - Register the `supporter` and `contributor` boolean-equal metadata records in the Discord application, then require `true` for each corresponding Discord role. This is a one-time operator action with the application's bot token. The server uses the OAuth client secret and discards the user's access token after verification. [Discord Linked Roles setup](https://docs.discord.com/developers/tutorials/configuring-app-metadata-for-linked-roles)
  - Discord menu verification looks up the linked supporter record and checks for a merged Happier pull request when Discord reports a verified GitHub connection. A refund or a first merged pull request takes effect at the next verification. Discord members can remove their existing role connection from Discord.
- GitHub (OAuth + optional org allowlist enforcement)
  - OAuth (used for linking a GitHub identity and for GitHub-only signup when enabled):
    - `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`
    - `GITHUB_REDIRECT_URL` (preferred) or legacy `GITHUB_REDIRECT_URI`
      - Set this to your server callback: `https://YOUR_SERVER/v1/oauth/github/callback`
    - Optional: `GITHUB_STORE_ACCESS_TOKEN` (`true` to persist encrypted user tokens; default `false`)
  - Auth policy / enforcement (enterprise / self-hosting restrictions):
    - `AUTH_ANONYMOUS_SIGNUP_ENABLED` (default `true`)
    - `AUTH_SIGNUP_PROVIDERS` (e.g. `github`)
    - `AUTH_REQUIRED_LOGIN_PROVIDERS` (e.g. `github`)
    - `AUTH_GITHUB_ALLOWED_USERS` (CSV list of lowercase GitHub logins)
    - `AUTH_GITHUB_ALLOWED_ORGS` (CSV list of lowercase org slugs)
    - `AUTH_GITHUB_ORG_MATCH` (`any`/`all`, default `any`)
    - `AUTH_OFFBOARDING_ENABLED` (default `true` when allowlists are set)
    - `AUTH_OFFBOARDING_INTERVAL_SECONDS` (default `600`)
    - `AUTH_OFFBOARDING_MODE` (`per-request-cache`)
    - `AUTH_GITHUB_ORG_MEMBERSHIP_SOURCE` (`github_app` recommended when org allowlist is set, or `oauth_user_token`)
  - GitHub App mode for org membership checks (recommended; avoids relying on user OAuth tokens):
    - `AUTH_GITHUB_APP_ID`
    - `AUTH_GITHUB_APP_PRIVATE_KEY` (PEM)
    - `AUTH_GITHUB_APP_INSTALLATION_ID_BY_ORG` (e.g. `acme=123,other=456`)
- Hosted realtime Voice callbacks (0.3 development): set `VOICE_BRIDGE_INTERNAL_PORT`
  on Home to start a dedicated listener. `VOICE_BRIDGE_INTERNAL_HOST` defaults to
  `127.0.0.1`; use a private network bind for a bridge on another host. Set
  `VOICE_BRIDGE_SERVER_INTERNAL_URL` on the bridge to that listener's HTTP(S) base
  URL and share `VOICE_BRIDGE_INTERNAL_SECRET`. Keep it off public ingress.
  Public Home HTTP and Iroh do not register `/internal/voice/leases/*`.
  Configure both services before enabling hosted Voice. The Home API requires
  the private listener to bind before minting new leases. A bind failure logs a
  warning with its error code and leaves ordinary Home HTTP available. When another
  process still has the port, such as the previous Home during a restart, Home
  tries again every second until the port is free. The Home API recovers expired
  leases from saved usage attestations regardless of private listener availability.
  Home holds the reservation while a recent bridge heartbeat leaves a final close
  report pending. The recovery worker settles the last saved attestation if the
  heartbeat expires without a close. This gives the final report time to reach
  Home without extending the bridge's signed session deadline. Both the private
  listener and recovery worker stop with the Home API.
  - Voice Packs (0.3 development) use the existing authenticated Polar checkout on web.
    Set `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET` and `HAPPIER_VOICE_PACKS__CONFIG` on Home.
    The versioned catalog is `{"v":1,"packs":[{"minutes":200,"polarProductId":"<Polar product UUID>","amountMinor":1200,"currency":"usd"}]}`.
    Set the corresponding fixed-price, one-time Polar product to the same amount and currency.
    `amountMinor` describes that price, while Polar owns the actual checkout charge.
    The minutes picker displays the configured sizes and prices. Omitted or malformed catalogs
    disable new pack checkout.
    Subscribe the signed `/v1/billing/polar` endpoint to `order.paid`, `order.updated`,
    `order.refunded`, `dispute.created` and `dispute.updated` (Polar API `2026-10`).
    Incoming events identify the Account. Reconciliation re-reads current paginated orders and pack disputes.
    Refunds remove the refunded share of the original seconds, rounding the removed seconds up.
    The refund ratio uses Polar's pre-tax principal (`net_amount + applied_balance_amount`)
    and `refunded_amount`. Terminal disputes remove the full pack,
    following [Polar's benefit revocation policy](https://polar.sh/docs/features/disputes).
    Duplicate and out-of-order deliveries never grant the same order twice or restore reversed credit.
    Removing a SKU stops new grants; orders already credited still receive refunds and chargebacks.
    Prepaid Pack credit is available during plan grace and when a personal plan is set to end.
    An active Team subscription set to cancel keeps its monthly Voice allowance until its paid period ends.
  - Optional controls:
    - `HAPPIER_FEATURE_VOICE__ENABLED` (`true`/`false`, default `true`)
    - `VOICE_FREE_SESSIONS_PER_MONTH` caps free Voice sessions per month. It also caps renewable sessions when `VOICE_FREE_MINUTES_PER_MONTH` is unset on a self-hosted Home. `0` disables the count cap.
    - `VOICE_FREE_MINUTES_PER_MONTH` sets the base monthly Voice allowance. An explicit `0` includes no base minutes. A self-hosted Home with this setting unset renews its allowance per session.
    - `VOICE_MAX_CONCURRENT_SESSIONS` (default `1`)
    - `VOICE_MAX_SESSION_SECONDS` (default `1200`, min `30`)
    - `VOICE_MAX_MINUTES_PER_DAY` (default `0` = unlimited; global per-user guardrail)
    - `VOICE_TOKEN_MAX_PER_MINUTE` (default `10`, `0` disables rate limiting)
    - `VOICE_COMPLETE_MAX_PER_MINUTE` (default `60`, `0` disables rate limiting)
    - `VOICE_LEASE_CLEANUP` (`true`/`false`, default `false`)
    - `VOICE_LEASE_RETENTION_DAYS` (default `30`, clamp 7–365)
    - `VOICE_LEASE_CLEANUP_INTERVAL_MS` (default `21600000` = 6h, min `10000`)
  - In 0.3 development, reservation release reconciles provider-attested terminal
    conversation usage through the same settlement owner as completion. Active,
    unknown or unverifiable provider state does not free the reservation. Tokens
    without a usable provider conversation identity remain reserved; expired
    unsettled leases remain quota-counted through their UTC grant month and day
    windows rather than disappearing during retention cleanup.
- WorkOS SSO and Directory Sync (0.3 development; see
  [enterprise-identity.md](enterprise-identity.md)):
  - `WORKOS_API_KEY`, `WORKOS_CLIENT_ID` — the deployment owns the WorkOS platform
    credentials. Teams never store an API key; they store exact WorkOS organization and
    connection references.
  - Both must be present. Neither set reports `not_configured`, exactly one reports
    `partial_configuration`, and an unusable pair reports `invalid_configuration`. All three
    surface to administrators as `workos_platform_unavailable`, so a half-configured
    deployment fails closed instead of appearing to work.
  - Changing either value changes the WorkOS runtime fingerprint, which invalidates
    already-started OAuth attempts bound to the previous runtime.
- Logging format: `apps/server/sources/utils/logging/log.ts#resolveServerLogFormat` owns the default. An explicit `HAPPIER_SERVER_LOG_FORMAT` (Home settings or env) wins; otherwise `NODE_ENV=production` (every server Docker image stage) writes JSON stdout on the main thread, and development (source, stacks) keeps the `pino-pretty` transport worker, whose ring-buffer poll wakes about once a second while idle. The registry entry has no static default, so the Home setting stays editable in Docker.
- Sentry native CPU profiling (development source): `SENTRY_PROFILE_SESSION_SAMPLE_RATE` defaults to `0`. A positive rate enables the native integration on Node. Bun-based servers cannot load the V8 profiler; they emit a `profiling-unavailable` warning and retain Sentry error capture. Native profiling is not available in Bun-compiled server binaries.
- Debug logging: `DANGEROUSLY_LOG_TO_SERVER_FOR_AI_AUTO_DEBUGGING` (enables file logging + dev log endpoint).

## Happier Cloud billing product IDs (0.3 development)

Set `HAPPIER_PLANS__CONFIG=cloud` to use the canonical prices, billing
intervals, and entitlements. Put the deployment's product IDs in
`HAPPIER_PLANS__PROVIDER_PRODUCTS` and restart the server. Home Settings
cannot edit this value.

- Set `POLAR_ACCESS_TOKEN` and `POLAR_WEBHOOK_SECRET` for Cloud billing.
- Supply `polar.planPrices` with one
  `{ planId, interval, productId }` per paid price. Supply the Polar UUIDs in
  `polar.teamSeat`, `polar.supporter.monthly`, `polar.supporter.once`,
  `polar.alwaysOn.managedServers`, and `polar.alwaysOn.serverMonitors`.
- If `REVENUECAT_SECRET_KEY` is set, supply one `store.planPrices` entry per
  paid price with `{ planId, interval, offeringId, productIds: { appStore, playStore } }`.
  Use the shared RevenueCat offering ID in `offeringId` and the exact IDs for
  each store in `productIds`. Set `store.supporterOfferingId` to `supporter_once`.

  | Monthly plan | Offering | App Store product | Play Store product |
  | --- | --- | --- | --- |
  | Plus | `plus` | `dev.happier.app.plus.monthly` | `plus:monthly` |
  | Pro | `pro` | `dev.happier.app.pro.monthly` | `pro:monthly` |
- Omit the store section if RevenueCat is unconfigured. Voice Packs and Backup Vault
  still use their respective provider settings. Their configured Polar IDs,
  including legacy Vault IDs, must be distinct from the plan and add-on IDs.
- A self-hosted Home using Supporter codes publishes the public `supporter_once`
  offering when it falls back to Happier's Supporter checkout. The client uses its
  bundled store key and the Home's saved Supporter code for the native purchase.
- Deployment-supplied `HAPPIER_PLANS__OVERRIDES` can set fields at or above the Cloud catalog. Schedule reductions through the Home Plans editor so affected Accounts get notice.
- Account and Team subscriber caps can be set in the Home Plans editor. The version 1 override stores `subscriberCaps` in the active and scheduled snapshots so a scheduled cap takes effect with its snapshot. Before upgrading an early 0.3 development Home that used top-level `subscriberCaps`, move it into `active` and copy it into `scheduled.values` if a schedule exists.

An eligible Home can enable yearly Plus on the web by adding
`{ "planId": "plus", "interval": "year", "productId": "<Polar UUID>" }` to
`polar.planPrices`. The bound Polar product must recur once per year at USD 69
and carry the product metadata `happier_kind=plus` and `happier_interval=year`.
That metadata lets the Home recognize paid terms after the offer binding is
removed. Leave the entry out to keep the offer and checkout off. Included
allowances still reset monthly. Store mappings remain monthly.

Polar handles refunds. In unreleased 0.3, the daily billing worker sends the
yearly Plus renewal notice through Home transactional mail around 30 days before
the annual charge. It finds due subscriptions using the stored period end and
confirms the renewal with Polar before sending. A failed submission retries on
the daily sweep while at least 15 days remain. Before enabling yearly Plus for
customers, verify Home SMTP delivery within California's 15–45 day window and
confirm the yearly product's Affonso rule described below.
[California Attorney General renewal notice guidance](https://www.oag.ca.gov/news/press-releases/attorney-general-bonta-issues-consumer-alert-california%E2%80%99s-automatic-renewal-law)

### Removing the former Lite offer

On the carrying Cloud deployment, keep `HAPPIER_PLANS__CONFIG=cloud` and remove
the monthly `planId: "lite"` entries from
`HAPPIER_PLANS__PROVIDER_PRODUCTS.polar.planPrices` and, when configured,
`HAPPIER_PLANS__PROVIDER_PRODUCTS.store.planPrices`. Keep the Plus and Pro
product IDs. In `HAPPIER_PLANS__OVERRIDES`, remove `plans.lite` and
`subscriberCaps.plans.lite` under both `active` and `scheduled.values`. The
catalog pairs USD 6.99 Plus with 20 monthly voice minutes, one concurrent
Voice session and five uptime checks.

After owner approval, publish the website and deploy the Cloud config with the
matching catalog revision. Verify the public and signed-in offers before
archiving Happier Lite in Polar.

### Referral provider configuration

Plans use one Account attribution for customer and affiliate referrals. Configure
`AFFONSO_API_KEY` for the Cloud program to validate affiliate codes. Only
eligible web subscription checkouts send the verified click to Polar. The
Affonso program owns the commission rate, duration, and payment. Before
enabling commissions, compare the program configuration with the approved 20%
for the first 12 months of core and Team subscriptions, the $8 fixed override
for each Max or Ultra invoice, and the $0 pack and add-on exclusions.
For yearly Plus, apply the same percentage as monthly Plus to the first annual
payment only, with no additional reward. Both checkouts send the same verified
`affonso_referral` metadata. Confirm the yearly product matches the intended
Affonso rule before enabling it. Polar sandbox sales do not appear in Affonso.
[Affonso checkout integration](https://affonso.io/help/integrations/polar/polar-checkout-api),
[Affonso incentive rules](https://affonso.io/help/commissions/what-are-incentives-and-rewards)

`HAPPIER_BILLING__NATIVE_REFERRAL_OFFERS` is a private restart-time JSON catalog.
With `v: 1`, set these fields for the monthly product identifiers already
configured in Plans.

| Field | Contents |
| --- | --- |
| `apple.appId` and `apple.lowStock` | Numeric App Store app ID as a string and the remaining-code count that triggers a replenishment warning. |
| `apple.products[productId]` | First-month `offerId` and one-time `codes` from App Store Connect. Keep unused batches and previously issued codes available through their redemption window. |
| `apple.rewards[productId]` | A separate earned-reward `offerId` and one-time `codes`. Omit `discountMinor` for a free month, or set it to the USD cents delivered by the configured App Store price point. The billing owner issues a code only when an earned credit covers the discount. |
| `play[productId]` | `basePlanId` and `offerId` for a developer-determined first-month offer. Use the RevenueCat `rc-ignore-offer` tag so default purchases leave eligibility to the billing owner. |

Keep both Apple code pools private. RevenueCat delivers authenticated
production purchase receipts to `/v1/billing/revenuecat`. Verify that the
receipt's offer identifier matches the configured value before enabling either
store. An empty Apple first-month pool can offer the web checkout where that
price is configured. An empty reward pool leaves the credit available pending
replenishment.

Before rollout, run `happier-server --check-cloud-polar-products` with the Cloud
deployment environment. The command checks the live prices and billing intervals
for the configured Polar products. It exits with an error if Polar is unreachable
or a product does not match the catalog. Ordinary server startup can proceed
during a Polar outage.

Startup refuses incomplete Polar credentials, missing, duplicate, unknown,
or malformed mappings, and configured add-ons whose amounts or entitlements
differ from the Cloud catalog.
Use the reported reason to correct the deployment values before restarting.
When moving an existing Cloud deployment from a copied JSON catalog, carry
forward its existing product IDs so the same provider products stay attached
to the canonical offers.

## Happier Cloud as the default Account Service (0.3)

Official 0.3 builds select Happier Cloud (`https://api.happier.dev`) as the default Account Service
through their [build profile](feature-gating.md#first-run-defaults-and-setup-admission-03-development).
Source builds without a profile have no hosted Account Service or Home default. Clients
treat it exactly like a self-hosted one: every method, creation path and reset is read from what it
advertises. The operator-facing contract is the published
[Running your own Account Service](../apps/docs/content/docs/self-hosting/auth.mdx) section; this
records what the Happier Cloud deployment itself must set.

Observed 2026-09-25: production runs 0.2. `GET /v1/features` has no `capabilities.accountDirectory`,
`capabilities.server` is empty (no canonical URL), GitHub is enabled but not configured, and
`/v1/auth/entry` does not exist. Current clients therefore show "Happier Cloud can't find Homes yet"
and no sign-in methods. Nothing changes until Cloud deploys 0.3.

For email and password on Happier Cloud once it runs 0.3:

- `HAPPIER_CANONICAL_SERVER_URL=https://api.happier.dev`. Without it, clients reject the service
  (no stable audience for the Account Directory key challenge).
- `HANDY_MASTER_SECRET`: already required. It derives the Account Directory signing key, so it must
  stay stable; rotating it changes the key Homes pin.
- `HAPPIER_ACCOUNT_SERVICE_DISPLAY_NAME` is optional. Clients already call the default service
  "Happier Cloud".
- `HAPPIER_FEATURE_AUTH_EMAIL_PASSWORD__ENABLED=1` and `HAPPIER_FEATURE_AUTH_EMAIL_PASSWORD__PROVISION_ENABLED=1`.
  Both are on by default; set them explicitly so a later default change is not silent.
- SMTP, required for account creation, "Forgot password?" and sign-in email changes:
  - `HAPPIER_AUTH_EMAIL_SMTP_HOST` and `HAPPIER_AUTH_EMAIL_FROM_ADDRESS` (for example `no-reply@happier.dev`);
  - `HAPPIER_AUTH_EMAIL_SMTP_PORT` and `HAPPIER_AUTH_EMAIL_SMTP_SECURE` (465 with `true`, or 587 with `false`);
  - `HAPPIER_AUTH_EMAIL_SMTP_USERNAME` and `HAPPIER_AUTH_EMAIL_SMTP_PASSWORD` from the mail provider;
  - optionally `HAPPIER_AUTH_EMAIL_FROM_NAME=Happier`.
- Mail links also need an application origin and a published Home connection descriptor:
  `HAPPIER_WEBAPP_URL` (for example `https://cloud.happier.dev`) and the public HTTPS ingress
  (`HAPPIER_PUBLIC_SERVER_URL`). Without them the mail-dependent actions are reported unavailable
  (one readiness owner: `resolveAuthEmailReadiness`, SMTP **and** a buildable link), so clients do
  not offer them.
- Public sign-up policy (`shouldDenyPublicSignupProvisioningAction`) still applies to email
  account creation. Decide it together with key sign-up.

Without SMTP, clients show email and password sign-in only: no "Create an account" by email and no
mailed reset. That is safe, but new users could then create accounts only with a key.

## Managed identity provider secrets (0.3 development)

Database-managed provider credentials — OIDC client secrets and GitHub App private keys and
client secrets — are write-only. They are encrypted with the existing server operational
encryption under a domain-separated path
(`storage / identity_provider_instance / <id> / <kind> / secrets / v1`), decrypted only for the
selected runtime, and never returned by any read; administration responses carry only a
`configured` boolean.

These are operational secrets the Home can read, not end-to-end encrypted material, and they
derive from `HANDY_MASTER_SECRET`. Losing or rotating that master secret makes existing
provider secrets undecryptable: the affected provider fails closed with
`provider_secret_unreadable` and must have its credential re-entered. Include managed identity
providers in the blast-radius assessment for any master-secret rotation plan.

## Managed identity networking (0.3 development)

Database-managed OIDC resolves its network policy in
`apps/server/sources/app/auth/providers/managed/managedIdentityNetworkPolicy.ts`.
The deployment is the outer ceiling: absent or malformed
`HAPPIER_FEATURE_AUTH_MANAGED_IDENTITY__PRIVATE_NETWORK_ENABLED` leaves managed
providers public HTTPS-only on port 443. When explicitly enabled, the persisted
Home policy may permit exact private hostnames, CIDRs, and ports. Team
administration cannot widen that policy. File/environment OIDC retains its
existing deployment-trusted policy through the same outbound transport.

The catalog includes the effective network policy and, for a Team-bound provider,
the exact Team connection revision in the selected runtime's fingerprint.
Finalization resolves it again in the transaction that commits the identity
changes, so an earlier OAuth attempt cannot authorize against a changed policy or
Team connection. The outbound owner enforces DNS/address, connected-peer, TLS, redirect,
timeout, header and decoded-response bounds; callers do not substitute a plain
fetch implementation.

Managed administration and composed live sign-in validation are still in progress;
this is development architecture, not a stable/preview availability claim. See the
[operator OIDC guide](../apps/docs/content/docs/self-hosting/auth-oidc.mdx) for
configuration and the deployment-provider compatibility boundary, and
[enterprise-identity.md](enterprise-identity.md) for the surrounding provider, Team
connection, and directory domain.

## Docker image
A single multi-target Dockerfile is provided at `Dockerfile`.

Build targets:
- API server: `server`
- Worker: `server-worker`
- Website: `website`
- Webapp: `webapp`
- Docs: `docs`

Key notes:
- The server defaults to port `3005` (set `PORT` explicitly in container environments).
- The image includes FFmpeg and Python for media processing.
- In development source, `server`, `server-worker`, and `server-stress` share the existing production dependency projection. Redis validation tools stay development-only; generated Prisma clients and native runtime dependencies remain in the images.
- The server entrypoint (`apps/server/scripts/run-server.sh`) runs `prisma migrate deploy` on startup by default (set `RUN_MIGRATIONS=0` to disable). On Postgres, it retries on advisory-lock contention.
- Health-managed Postgres deployments use one pre-deploy Job running the prebuilt image's `/opt/happier/server/happier-server-migrate` through the image entrypoint with `RUN_MIGRATIONS=0`. The entrypoint supplies the image's forward-recovery capability. Stop all 0.2 API and worker processes before the Job and start their 0.3 replacements with `RUN_MIGRATIONS=0` after it completes. The Job is independent of API probe deadlines. Source-built images use their provider migration script. Managed Home migration admission remains owned by `apps/server/sources/app/runtime/updaterMigrationAdmission.ts`.
- Before a MySQL deployment first applies
  `20261220000100_v03_consolidated`, follow the
  maintenance-window, old-writer drain, trigger-authority/configuration, and
  definer-lifetime preflight in `docs/release-process.md`. The MySQL migration
  command fails closed unless that pending transition has exact operator
  admission and its live trigger prerequisites pass. A normal rolling
  entrypoint deployment is unsafe for that one non-atomic transition.

## Socket.IO Redis cluster transport

When `HAPPIER_SOCKET_ADAPTER=redis-streams` (or the legacy
`HAPPIER_SOCKET_REDIS_ADAPTER` boolean) is set together with `REDIS_URL`, the
API role joins a Socket.IO cluster through
[`@socket.io/redis-streams-adapter`](https://github.com/socketio/socket.io-redis-streams-adapter)
`0.3.1` in current development source; stable/preview deployment availability is
not established by this document.

Home Iroh composition is currently limited to a single serving API instance.
In unreleased 0.3 development source, a single API process using `redis-streams`
(including its legacy boolean alias) may declare `HAPPIER_HOME_IROH_HOLDER=1`
in that process's deployment environment. This process alone holds the persistent
endpoint key and runs Home Iroh. The declaration is process-local, restart-applied
and cannot be changed through Home settings. Exactly one process may declare
itself holder for a Home; never copy the marker to a replica-wide environment or
share a live endpoint key between processes. Startup logs the typed diagnostic
`iroh_holder_declared`; existing key-loss and EndpointId-drift refusals still apply.
The declaration is operator authority, not leader election or proof of exclusivity.

Without the marker, `redis-streams` stays HTTPS-only with
`iroh_multi_instance_unsupported`. Other processes remain HTTPS-only; they do not
serve or reconstruct the holder's Iroh descriptor. The default in-memory adapter
remains default-on. `HAPPIER_HOME_IROH_MODE=disabled` and the authorized Home
reachability opt-out still disable Iroh on the holder.

HTTPS-only descriptor publication requires eligible configured ingress, readable
continuity, and no incumbent Iroh publication. An existing committed Iroh descriptor
is not implicitly retired by topology unavailability: both feature projections may
omit the descriptor while retaining its continuity. Restore supported composition
or explicitly retire Iroh through its owner; do not reset continuity to force an
HTTPS-only publication.

Multi-replica followers reading the holder's full committed descriptor require a
persistence extension that is deferred to the first 0.3 cloud/alpha deployment.
An explicit holder currently supports the single-API-process redis-streams case;
it does not make discovery through multiple API replicas supported. A process
without the holder's committed facts must not retire or replace its Iroh identity.

Canonical socket-cluster owners:

- `apps/server/sources/config/socketAdapter.ts` — the one adapter option
  projection.
- `apps/server/sources/config/socketClusterRedis.ts` — the shared socket stall
  timeout and response/timer grace contract used by the projection and factory.
- `apps/server/sources/storage/redis/redis.ts` — the one socket-cluster Redis
  connection factory, its root accessor, and the adapter-facing client.
- `apps/server/sources/app/api/socket.ts` — the one `createAdapter(...)` call
  site and shutdown order.

### Two backplanes

| Traffic | Redis mechanism |
|---|---|
| Ordinary room broadcasts (connection-state recovery is disabled) | Redis Streams (`XADD`/`XREAD` on `socket.io`) |
| `fetchSockets`, `serverSideEmit`, `serverSideEmitWithAck`, broadcast-acknowledgement control traffic | Redis Pub/Sub (`socket.io#<namespace>#…` channels) |

Pub/Sub traffic is intentionally transient. A request published while Pub/Sub is
unavailable is never replayed after Redis recovers: the caller receives its
existing timeout/error and retries if the operation is still wanted. RPC target
discovery, external-action routing, and peer/tunnel coordination all consume
this path, so it is load-bearing beyond human presence.

In current 0.3 development source, RPC availability waits subscribe to method-room
joins through `socketRoomDiscovery.ts`. Local adapter joins and the closed
server-side `happier:socket-room:joined:v1` hint wake only that room's waiters.
Each wake reruns canonical discovery; the hint grants no authority and cannot
prove absence or single-client uniqueness. Untargeted `requireSingle` reads
still require a complete census. An ordinary wait has one grace-deadline timer
and no discovery poll. An admitted managed wake retains its existing
caller-currentness predicate checks, whose contract has no invalidation event;
those checks never trigger a census. Cancellation removes the subscription.
This server-internal hint requires the current API pool; it adds no client wire
fields, changes no RPC timeout, and is not a replay mechanism across a Pub/Sub
outage. Callers keep the existing timeout/error and retry contract above.

With Redis Streams adapter 0.3.1, membership comes from live Redis Pub/Sub
subscriptions (`serverCount()`), not adapter heartbeats. A nonresponsive peer
whose subscription remains connected counts toward a complete census and can
consume its full existing window. Closing that subscription removes it from
subsequent census membership.

### Development stack isolation

In unreleased 0.3 development, Stack derives `HAPPIER_SOCKET_ADAPTER_SCOPE` as
`hstack:<stack-name>` for `repo-dev-*` and `agent-qa-*` stacks. The server's one
adapter option projection appends this scope to both `streamName` and
`channelPrefix`: `socket.io:hstack:<stack-name>`. Ordinary broadcasts and RPC
census/control traffic therefore stay inside that stack on the existing Redis
instance. Source-mode remote placement projects the controller's scope before
assigning its target-local runtime identity; replicas of one stack share a scope.
API processes and split workers serving one stack must use the same scope.
Unscoped deployments retain `socket.io` for both backplanes.

This takes effect at each stack's next restart; changing source does not move a
running adapter. Restart repo-dev and the 0.3 `agent-qa-*` stacks through their
lifecycle owners. Old and restarted stacks can coexist: old processes keep their
shared scope while restarted stacks join only their own scope. Old stacks remain
exposed to each other's slow peers until restarted. The 0.2 stack is unchanged.
If Redis uses restricted ACLs, allow the scoped stream keys and Pub/Sub channels
in addition to the unscoped patterns below before restarting.

### Connections per API process

At `streamCount = 1` each API process holds **four** Redis connections, not one:

| Diagnostic `CLIENT` name | Purpose |
|---|---|
| `happier-socket-cluster:root` | Adapter `XADD`, `PUBLISH`, and `PUBSUB NUMSUB` commands |
| `happier-socket-cluster:adapter-1`, `happier-socket-cluster:adapter-2` | One blocking `XREAD` reader and one Pub/Sub subscriber; ordinals identify connections, not semantic roles |
| `happier-socket-cluster:relay-admission` | Exact peer-tunnel relay-grant admission claims |

The relay-admission connection reserves and commits one-time relay-grant claims
independently of the adapter's blocking reader and Pub/Sub recovery. It is not
another backplane or Redis pool.

Every adapter connection is built by the same factory, so each has independent
reconnect state, its own classified/rate-limited error diagnostics (`module:
redis-socket-cluster`, with the `connection` field naming the failing socket),
and command instrumentation. The names are diagnostics only; they carry no
authority. Size managed-Redis connection limits for four connections per API
replica, plus the separate application/worker connections.

The adapter owns the lifecycle of the connections it creates. Shutdown order is
`io.close()` (aborts the reader, disconnects the subscriber) → tunnel relay
coordinator close → `closeRedisSocketClusterClient()` (root only). Happier keeps
no competing duplicate registry.

### Fixed adapter options

`maxLen` (`HAPPIER_SOCKET_ADAPTER_MAXLEN`) and `readCount`
(`HAPPIER_SOCKET_ADAPTER_READ_COUNT`) remain the only operator tunables.
Everything else is fixed: `streamName`/`channelPrefix` `socket.io`,
`streamCount: 1`, `useShardedPubSub: false`, `onlyPlaintext: false`, and
`blockTimeInMs: 4_850` in current 0.3 development source.

The block is derived from the dedicated client's fixed 5,000 ms `socketTimeout`
minus ioredis 5.9.2's 100 ms finite-block response grace and the retry owner's
existing 50 ms stale-timer grace. The socket timeout and reconnect policy remain
unchanged. Both the configured and minimum supported adapter socket timeout are
5,000 ms; relay admission's separate 2,000 ms connection never runs this reader.
Compared with the former 100 ms block's nominal upper 600 empty returns per
minute per replica, the derived block permits at most 13. These are loop-derived
counts; Redis scheduling and transport overhead affect observed counts.
An arriving Stream entry releases `XREAD` immediately, preserving broadcast
freshness. Running servers adopt the change at their owners' next restart.

### Redis ACL

For Redis 6.2+ ACL users, the adapter-only rule tokens are:

```text
~socket.io &socket.io#*
+auth +info +client|setname
+xadd +xread
+publish +subscribe +pubsub|numsub
```

These are ACL tokens, not a shell command. Preserve other permissions required by
application Redis, worker streams and peer/tunnel coordination using `REDIS_URL`;
this is not a complete API-user ACL and must not replace one with `reset`.
`~socket.io` is the Stream key and `&socket.io#*` covers common request and private
response channels. Sharded commands (`SPUBLISH`, `SSUBSCRIBE`,
`PUBSUB SHARDNUMSUB`) and connection-state-recovery session keys are not required
by the active configuration.

The dedicated relay-admission connection uses the same API Redis credential but
has a separate, narrow command/key surface: `SET` for provisional claims and
`EVAL` scripts that read, update, or delete the exact
`peer-tunnel-relay-grant:v1:*` claim key. Grant the corresponding `SET`, `GET`,
`DEL`, and `EVAL` permissions plus that key pattern when server-routed peer
tunnels are enabled. Do not mistake those relay permissions for adapter
requirements or grant them to an adapter-only credential.

The command surface follows the pinned [0.3.1 adapter source](https://github.com/socketio/socket.io-redis-streams-adapter/blob/e4e38eb1065b04383749347f97b6442f60249a24/lib/adapter.ts)
and [Redis utilities](https://github.com/socketio/socket.io-redis-streams-adapter/blob/e4e38eb1065b04383749347f97b6442f60249a24/lib/util.ts).
A missing Pub/Sub permission can leave startup healthy while discovery degrades.
Check command failure metrics and Redis ACL denial logs and exercise a cross-node
query; do not assume every command rejection emits a `client_error` connection
log. Redis is trusted internal infrastructure: retain authentication, private
networking/TLS and least-privilege credentials because adapter messages have no
separate authentication or encryption.

### Upgrade and rollback: no mixed adapter generation

Adapter `0.2` and `0.3` nodes are **not** a supported serving cluster. A `0.2`
node publishes transient requests to the Stream while a `0.3` node publishes them
to Pub/Sub and answers on a private Pub/Sub channel, and `serverCount()` changes
from Stream heartbeats to Pub/Sub subscriber count. Ordinary broadcast bytes may
still cross versions, which makes the failure worse: RPC and tunnel logic can
conclude a live target does not exist.

- Single-node Home: ordinary process restart.
- Multi-replica: drain/stop the old Socket.IO API pool, confirm it no longer
  serves, then bring the new pool up as one compatibility unit.
- Confirm the ACL above before starting the new pool.
- Roll back with the same coordinated no-mix transition in reverse; never roll a
  single replica back while `0.3` replicas serve.
- Watch: Redis connection count (four per API replica), `redis-socket-cluster`
  diagnostics, RPC/tunnel outcome metrics, socket reconnect health.

A deployment with its own zero-downtime requirement needs separate old/new
load-balancer pools and isolated Redis adapter namespaces during cutover. That is
an operator topology decision; the application deliberately has no dual
`0.2`/`0.3` protocol.

### Validation recipe

Use `apps/server/sources/app/api/socket.redisStreamsAdapterCluster.integration.spec.ts`
for the real two-node adapter/ACL/restart/shutdown boundary, together with the RPC,
worker-emitter, tunnel and transfer suites for their current outer consumers.
A test's presence is not evidence that the current run passed.

In an isolated environment matching the target Redis version and ACL:

1. Connect clients to different API nodes and establish binary Stream fanout,
   remote discovery, server-side emit/ack, RPC and tunnel/transfer operations.
2. Stop Redis without restarting API nodes. Observe the current timeout/failure
   for an in-outage transient request; it must not hang indefinitely.
3. Restart Redis, wait for all eight transport connections to recover, and repeat
   those operations. Disconnect a remote socket and verify discovery removes it.
4. Shut down in production order and inspect `CLIENT LIST` with a separate
   operator credential. No socket-cluster or relay-admission connection may remain or reconnect
   after a grace interval longer than the five-second stale-timer boundary.
5. Repeat the full sequence twice; also exercise silent partition recovery and
   positive/negative restricted ACL cases. Do not grant administrative test commands
   such as `CLIENT LIST` or `ACL SETUSER` to the application's adapter credential.

`apps/server/scripts/validate.redisAdapterFanout.ts` creates two local test servers
against the selected Redis URL. It is an ordinary-fanout smoke check, not a probe
of deployed API nodes or certification of Pub/Sub/restart recovery. Use isolated
Redis: the script uses the same fixed Stream/channel names as the application.

From a development checkout, run `pnpm --dir apps/server run validate:redis-adapter`. Set
`REDIS_URL` to use an existing isolated Redis instance, or let the development
dependency acquire and start a temporary local instance. Root package configuration
defers acquisition until validation runs, so ordinary dependency installation does
not require Redis build tools.

### Prospective predecessor compatibility

On 2026-09-09, `../0.2` at `b23f95ed354e8d49183017e487bdb75f217017de`
declares adapter `^0.2.2` and resolves `0.2.3`. Its actual `socket.ts` calls
`createAdapter(getRedisClient())` with upstream defaults; `redis.ts` owns one
ordinary shared client. `config/socketAdapter.ts` and
`app/events/createRedisStreamsRoomEmitter.ts` do not exist there; adapter selection
is in `config/backends.ts`, and event routing uses the Socket.IO server through
`eventRouter.ts`/`connectionEventRouter.ts`. These inspected production and
lockfile paths have no staged or unstaged changes.

This source evidence requires the coordinated no-mix API rollout in both
directions. It does not certify a released artifact or deployment. The current
worker emitter's `uid`/`nsp`/`type` plus JSON `data` Stream envelope is accepted by
the pinned 0.3.1 decoder; the real emitter integration remains the deciding runtime
check. The adapter upgrade changes neither client handshake/events nor SQL state;
no client capability gate, persistence migration or dual-generation adapter is added.

## Kubernetes manifests
The canonical [Kubernetes recipe](../apps/docs/content/docs/self-hosting/docker.mdx#kubernetes) explains the examples in `apps/server/deploy`:

- `config.yaml`: explicit full/Postgres/S3, memory-adapter, single-process configuration; 0.3 canonical server identity is separate from ingress.
- `migrate.yaml`: one pre-deploy Job using the packaged migrator; create and await it before rollout. Migration admission can refuse an unsupported 0.3 upgrade.
- `server.yaml`: one `Recreate` Deployment and a Service on `3005`; numeric UID/GID 1000, startup/liveness `/health`, database readiness `/ready`.
- `happy-redis.yaml`: optional private-network Redis example for multi-replica deployments; not a default dependency.

Both migrator and server consume `happier-server-config` and `happier-server-env`; no External Secrets CRD is required. Pin the same validated image digest in both manifests. The metrics listener on `9090` supplies worker probes but is not exposed through the API Service. Database and S3 data are external; the pod's `/data` is temporary in this recipe and must be replaced by retained storage for SQLite or local files. Development 0.3 private Artifacts require a separate private S3 bucket, as documented above.

Keep `Recreate` for a multi-replica Redis API transition across adapter `0.2` and `0.3`: stop all old API pods before starting the new generation, including on rollback. The worker publishes the compatible Stream envelope and is not a Socket.IO discovery peer; its ordinary rollout strategy can remain. See the Redis cluster transport contract above. These examples and schema checks do not certify an unreleased 0.3 image or irreversible-data upgrade.

## Local dev helpers
The server package includes scripts for local infrastructure:
- `pnpm --filter @happier-dev/server run db` (Postgres in Docker)
- `pnpm --filter @happier-dev/server run redis`
- `pnpm --filter @happier-dev/server run s3` + `s3:init`

Use `.env`/`.env.dev` to load local settings when running `pnpm --filter @happier-dev/server run dev`.

## Host checkout requester authority (0.3 development)

Checkout-backed source acquisition belongs to `readDeploymentSourceIntentForHost`.
Before opening requester workspace rows or running Git in a local checkout, it
consumes the existing physical host requester identity decision. The custodian
and a verified Manage grantee on this Machine qualify for host checkout effects.
A Use grantee qualifies for their own checkout where the owner turned isolation
off (owner ruling 2026-11-23); the Environment's deployer policy has already
decided who may deploy. With isolation on, or for an unqualified requester, the
result is `agent_isolation_unavailable`.
Native and upload consumers propagate that refusal without another ownership
check. Stored definitions and workspace-free provider Git paths do not acquire
a checkout and are unchanged.

Deployment HTTP read eligibility derives from each ActionSpec's declared read
effect and transport, within the mint's admitted purposes. Preparation receipt
reads require its admitted deployment-child intent; a template mint without
that intent cannot borrow history from its otherwise selected Environment.
The existing admitted operand scope then binds the Home,
Environment, Source, target and receipt; an eligible read is not a grant to
another resource. Writes retain their exact preparation and retained-child
purposes. Repository-backed template preparation carries its selected Workspace
key in the signed admission and reads only that key through the Project row
owner. These are matched 0.3 development Protocol/Home contracts; older strict
development readers may reject the added optional Workspace projection.

Backup capture reads the desired Domain placements retained for its selected
target, including their captured Artifact versions. Prune reconstructs history
through that target's predecessor lineage and opens only demanded receipt
Artifacts. Standalone restore can publish revised volume bindings on the
selected target's active generation through the existing receipt and Artifact
CAS; it preserves lifecycle state, settlement time and target activation.
Reviewed Backup Configure preparation reads the newly created preview child,
using the preparation scope rather than the parent Environment.

Create's own preview preparation reads its captured template before allocation;
reviewed storage children read the allocated Environment. Allocation comes from
the existing Account/request-key relation and does not require a Deploy intent.
Native service adoption uses this same Create preparation owner. Its managed
allocation lookup names the adopted Machine and Home. Reviewed Create binds its
canonical child role and full storage-input digest; optional bindings bind their
canonical child role and the Environment allocated by that root. An unreviewed
adoption root cannot allocate an Environment itself.

## Authored Domain and binding Actions (0.3 development)

A template install that has saved its definition but cannot save required secret
bindings remains partial. New development writes retain incomplete secret
requirements until `deployments.bindings.set` commits; Deploy returns Home's
existing `secret_scope_*` reason before native work. Complete binding saves
restore readiness through the same writer. See [Environment installation
grants](encryption-machines.md#environment-installation-grants-03-development-source).

`deployments.domains.add` accepts either authored `content` or prepared Artifact
references. Both forms use the same canonical Domain content schema. The installed
Domain owner reads authored content for review without publishing it, then creates
the invocation's private Domain candidate after Action admission, before native
discovery opens it. Home permits only that signed candidate and binds the prepared reference
back to the admitted routing metadata. Team content uses the Environment owner's
existing Artifact grant path. Refused Action admission creates no private content.

In 0.3 development, `deployments.environments.maintenance.set` accepts
`serverId`, `environmentId`, and `enabled`. It submits one ordinary Domain Add
replacement per retained own-server Domain. Each replacement pins its source
Artifact and current revisions. The signed requester opens the pinned Domain
body through ordinary Artifact access, including a Team grant. The controller
changes `maintenancePage` and uses the existing private candidate and
compare-and-swap path. Each Domain returns its result, refusal, or pending
approval. The Action never retries a stale replacement.

For managed Caddy ingress, maintenance returns HTTP 503 after existing access
checks and without `Retry-After`. The application stays running. Outside HTTP
checks can report the 503 as downtime.

Platform addresses use these same Domain Actions, records and private Artifacts.
Their desired target is `{ kind: 'provider' }`, with an explicitly selected zone
for a Worker, rather than a native service, port or Caddy placement. The selected
runtime target declares `actions.domains.read/add/verify/remove`; the installed
host invokes those roles through its existing reviewed-child port. Provider DNS
instructions stay in the private Domain Artifact. A controller-signed observation
settles the public Domain state without putting the hostname or DNS values in
server-readable metadata or the root Domain Action result.

Provider lifecycle observations separately retain optional `builtInUrls` in
unreleased 0.3. Vercel contributes confirmed assigned `*.vercel.app` aliases,
excluding the unique deployment URL and custom domains; Workers contributes its
provider-enabled script `workers.dev` route. Vercel Production uses the confirmed
alias for its serving URL because the unique deployment address can require sign-in.
If alias assignment is unconfirmed, the production serving URL is absent. Preview
deployment URLs remain in `urls`. Missing built-in facts mean unobserved, while
`[]` records observed absence. These facts create no Domain artifact or removal operand.
Domains consumes the already-opened serving receipt rather than making another
provider request. Workers traffic changes reuse the same optional address reader
after native activation; an unavailable address read preserves proven activation.

Cloudflare Pages custom domains apply to Production. An initializing or pending
provider result leaves the Domain in its warning state and retains the provider's
CNAME and, when supplied, TXT instructions. Check again reads the provider's domain status without adding or
retrying it. Workers custom domains require a Production script and an explicit
zone from the linked Cloudflare Account. Zone selection reuses the existing
Cloudflare selection owner with deployment custody and does not enumerate
tunnels or choose a zone from list order. Pages Preview and Workers Preview
custom domains return `unsupported_action`; neither request changes the
Production target. These are unreleased 0.3 source contracts.

Vercel Domain observations keep ownership and routing separate. Pending ownership
retains its TXT challenge alongside any routing instructions. Routing uses the
provider's preferred (rank 1) A records for an apex or CNAME for a subdomain,
without combining conflicting record families at the same name. A Domain is
active only when ownership is verified and routing is configured. These are
unreleased 0.3 source contracts.

Check again reads the selected Vercel Project Domain and its DNS configuration.
An unverified Domain retains its TXT instructions. A token denied Domain access
returns a typed refusal with the provider's cause. If Vercel requires ownership
verification after you publish the challenge, complete it in Vercel, then
check again in Happier.
[Vercel Project Domain API](https://vercel.com/docs/rest-api/projects/get-a-project-domain) ·
[Vercel Domain configuration API](https://vercel.com/docs/rest-api/domains/get-a-domain-s-configuration)

Cloudflare's Pages add and Workers attach responses return the Domain object,
and a successful Cloudflare or Vercel delete acknowledges removal. The adapter consumes those
responses directly. It does not re-read its own writes to demand a stronger
absence or visibility guarantee. A separate Check again remains a read of the
provider's current state. See the official [Pages domain API](https://developers.cloudflare.com/api/resources/pages/subresources/projects/subresources/domains/)
and [Workers domain API](https://developers.cloudflare.com/api/resources/workers/subresources/domains/),
and Vercel's [project Domain removal API](https://vercel.com/docs/rest-api/projects/remove-a-domain-from-a-project).

Own-server teardown includes removal of retained provider Domains from earlier
runtime Links. Its review includes their provider children. The accepted job captures their private Domain,
Environment and Link references under the same controller and request proof.
Cleanup invokes those exact reviewed children and settles their signed Domain
observations through the existing removal owner. The bundled platform targets
use the explicit detach-and-keep-running path to keep remote resources and
Domains. A provider Delete instead reviews the exact Domain removals alongside
provider teardown and observation. The review names each Domain being removed.
A changed Domain removal requires a fresh review before any effect is attempted.

A Domain's reviewed Cloudflare Named selection also selects tunnel placement when
the Environment has no ingress setting. The Domain route-selection owner supplies
that effective ingress to both controller discovery and native setup. The selected
configure child must acknowledge the tunnel route and proxied DNS CNAME before
native activation can settle the Domain as active; a failed or unknown configure
result cannot be replaced by successful public Caddy activation.
The prepared body update carries the Artifact owner's matching revision provenance
and key envelope through the existing Artifact writer, keeping the new body readable
without changing the retained header.
If preparation fails after Cloudflare acknowledges a tunnel ID, the Domain saves
that ID before returning the failure when its content update succeeds. Its typed failure identifies the retained
tunnel and adoption recovery, preserving the provider's original cause and safe
response diagnostic. The Domain host settles preparation and subsequent native
failures through the same failure owner. Its closed public failure contract retains
these recovery facts in the operation and approval readers. After resolving the cause,
the address row's Adopt action reviews the existing Domain Add with the saved tunnel.
If the content update itself fails, Adopt authors that exact tunnel selection through
the same Add action. Neither recovery creates a replacement tunnel. Remove cleans only its owned routes;
the shared tunnel remains available for deliberate inspection or retirement.

After a template's Deploy succeeds, its Domain step invokes that same authored
Action through the admitted reviewed-child issuer. The existing signed child
proof carries the Domain-native projection, and Home binds its candidate to the
template's allocated Environment and exact child input. The template does not
publish private Domain content before child admission. The finite Deploy receipt
does not authorize generic Artifact publication afterward. Native failures retain
the canonical typed Home refusal and HTTP status through Domain settlement.

The shared UI API and deployment editor send `set` and `remove` to
`deployments.bindings.set`.
`prepareDeploymentBindingsForHost` owns applying the patch, preparing the private
Environment candidate and sealing its admitted secret uses. UI and agent callers
of that shared API do not publish those private candidates themselves.
Removing an own-server database role that withdraws its dedicated Saved Secret
reference keeps the surviving installation grants inside Home's binding
transaction. The removal does not open credentials or rerun database role setup.

For `deployments.environments.update`, the current content reference, revision CAS
and `patch.ingress` already express the authored change. The Environment content
owner opens the current private content and prepares the changed candidate after
Action admission. The same Action serves UI and agent callers. Home binds the
candidate to the admitted patch and CAS; dedicated binding, backup and template
fields remain unchanged by this ingress preparation. Cloudflare Tunnel accepts a
nonempty own-server member set; edge Caddy retains its two-Machine requirement.
For Cloudflare Tunnel, `patch.ingress.connectorsPerMachine` defaults to one.
On the next apply the existing Domain owner reconciles that many connectors
per serving Machine. Happier retains the first connector's name and appends
`-2`, `-3`, and so on for further replicas. They use the same sealed token.
Extra connectors cover a connector restart or crash. Use separate Machines
to cover Machine failure. [Cloudflare limits a tunnel to 25 replicas across
all Machines](https://developers.cloudflare.com/tunnel/configuration/#replicas-and-high-availability).

For a failed Cloudflare Domain whose preparation was not saved, Remove derives the
current private origin through the same native observation and route-selection
owner as Add, then includes that service in the existing reviewed disable child.
The disable owner resolves the exact reviewed tunnel name in its reviewed account
without creating a tunnel. No matching tunnel completes remote cleanup. A match
removes only the owned hostname/path routes with that exact service and DNS CNAME
records at those hostnames targeting that tunnel; it keeps the tunnel. A foreign
route or DNS record returns `route_conflict`. An unavailable native origin returns
a typed refusal; a changed origin requires manual Remove after redeploy. Recorded
preparation continues to use its retained tunnel and ownership coordinates.

## Implementation references
- Entrypoint: `apps/server/sources/main.ts`
- Dockerfile: `Dockerfile`
- Kubernetes manifests: `apps/server/deploy`
- Env usage: `apps/server/sources` (`rg -n "process.env"`)

Publish keeps its Action operation nonterminal with `outcome_uncertain` (or
`stop_unconfirmed` after an observation abort) when its Workflow Run's terminal
outcome cannot be observed. Recovery retains the Run ID, Publish operation and
observed child operations; cancelling or recovering work targets that existing Run.

## Time-anchored investigation tasks (0.3 development)

The default Investigate task and guided automation tasks ask for the occurrence
time, exact attempt and source revision, retained before/after logs and metrics,
a code comparison, an alternative explanation, missing inputs and the next action.
The handoff carries owner-read addresses and retained time/attempt/revision references,
including a predecessor receipt when recorded, rather than log or metric snapshots.
Notice capture time remains distinct from occurrence time. Missing history must be
reported as unavailable; current health and vitals cannot reconstruct the past.


## Environment secret recovery and Compose use review (0.3 development)

Reinstalling a runtime Machine can keep its Machine ID while replacing the
installation and its keys. Deployment admission remains bound to the recorded
installation, because every Machine secret grant is sealed to one installation
key. Only the Machine's own Account can register a new installation for its ID.
To resume, keep the Environment. Replace its runtime Target Link with the same
Machines at their current installations (`deployments.targets.link` with
`replacesLinkId`). In a fleet, the reinstalled member rejoins and needs no
teardown proof, because the retired installation can no longer run anything.
Then save the bindings again (`deployments.bindings.set`). That step re-seals
Saved Secrets and Environment values to the new installation, and it refuses a
reference the person can no longer open. Then deploy. The Compose project name
comes from the Home and Environment IDs, so any volumes that survived the
reinstall are reused. Backups keep the Environment's repository and credential
bindings, so existing snapshots open with the same repository credential. The predecessor Link stays as history
until it is detached. Review domain routes and private shares explicitly during
cutover.

One server owner decides that a runtime Machine was reinstalled
(`readDeploymentRuntimeReinstallMembersInTx`). It finds a Link member whose
Machine is still current but now runs a different installation. Deploy,
Rollback and Promote are refused at admission with `credential_scope_denied`.
The refusal details carry `reason: machine_installation_replaced`, the
`machineId`, and `actionIds`, the three Actions above in order
(`DEPLOYMENT_MACHINE_REINSTALL_ACTION_IDS_V1`). Backup Run gets the same
refusal. The shared recovery presenter routes it to the `reinstall`
destination. `deployments.environments.get` carries the same fact as
`runtimeReinstall`: the reinstalled Machines with their retired and current
installations, and `available`, which is the Link writer's own admission
(Source manage plus Machine Manage). It also lists which captured Saved
Secrets re-seal by themselves (`savedSecrets.reseal`) and which must be chosen
again (`savedSecrets.reenter`). Whether volumes survived is a fact on the
Machine, observed by the Deploy that follows.

An unavailable Saved Secret keeps its metadata-only binding notice. After withdrawal or
deletion, Overview and Variables offer the existing Machine service controls for the
Environment’s recorded native generations. Withdrawal leaves an admitted process running;
Stop is an explicit service control. Start controls the same generation without recreating a deployment. Native service
pushes decide when Start becomes available after Stop. The existing service Action owns
Environment approval and current-generation admission.

In 0.3 development, the Environment service collection and Variables collection
use the shared multiple-selection owner and one selection action bar each.
Selected service Restart uses the same `createDeploymentActions.restart` input
and outcome presenter as the row menu, retaining each service's accepted,
observed, approval, unknown, unsupported, or typed refusal result. The selected
count is confirmed before effects. Variable removal uses the existing editor's
atomic `putMany` edit; a Both row contributes both binding identities. This
changes only the binding draft until Save, and a refused edit retains its typed
cause. Environment teardown, cancellation, and deletion remain individual actions.

At deploy review, the native Compose normalizer supplies interpolation names from its merged
source model. The host compares those names with admitted Environment variable bindings and
projects optional name-only `variableUseWarnings`: bindings without an interpolation
reference, and interpolation references without an Environment binding. These are nonblocking
review warnings, not inferred missing or empty effective values: Compose may supply a default.
The UI does not parse Compose when the Variables page opens, and no source text, secret value,
reference address or guessed file/line location enters this fact. Unused extension definitions
are excluded after native expansion. The existing native interpolation-reference scanner also
protects secret build arguments; escaped `$$` remains literal in both consumers.

For repository Environments with an explicit Railpack definition, the selected
root, framework, start command and port overrides are bound in the canonical
approval-preparation digest, along with the resolved source and effective
build and runtime variable names. An Environment edit makes the old approval
stale. Plain variables default to both phases and can select either phase
explicitly. Private bindings are runtime-only. Native image preparation invokes
the pinned builder once per selected platform and records the plan steps,
secret names and verified image digest on the existing own-server receipt.
Activation and rollback use the recorded port for the runtime platform's image.
Missing start or port is a typed refusal with override recovery in the
Environment settings.

Reference address changes are compared with the serving receipt by the existing materialization
owner at deploy review. The review carries the binding name, phase and observed route when
available. A running release keeps its recorded address until a person deploys again.

### Retained check uptime (unreleased 0.3)

The machine-services health observer stores compact daily sample counts in each
check's existing encrypted Account KV checkpoint. `healthResultProjectionSchema`
adds optional `checks[].history`: `lastObservedAt`, `uptimePercent`, and `days[]`
with `dayStartAt` (UTC), `up`, `down`, `degraded`, `unknown` and `uptimePercent`.
The window is today plus the preceding 29 UTC calendar days. Percentages are
`100 × up / (up + down + degraded)`; unknown-only or empty windows return null.
This is sampled availability, not inferred wall-clock availability. Missing days
remain unobserved. Older checkpoints have no history until a new sample arrives;
there is no backfill or fabricated pre-install history.

`readConfiguredHealthResults` / `useConfiguredHealthResults` carry this projection
through the existing Account KV push subscription. The shared
`healthResultProjectionAt` owner expires buckets at read time even while the
observer is disconnected. Existing probes append samples and prune storage;
re-adopting the same observed timestamp does not append it again. No new probe,
timer, table, poll or alert transition is introduced. A held view crossing UTC
midnight refreshes on its next existing read or push.

## Database Move Workflow (0.3 development)

The data-safe Move starter uses the existing Workflow Run and Action owners.
A data Move restores on the source's own data installation with the source's
existing seal, or on another Machine the person's Account holds.
`isDeploymentDataMoveOnSourceMachineV1` decides which. For another Machine the
Move's first step seals the source backup credential for the destination data
installation (`copyRestoreSeal`, see Cross-Environment copy) before any writer is
stopped. The sheet, Agents and the CLI all start the same Run. A refused seal (a
Machine another Account holds, a stale installation, no backup credential, or
Saved Secret material the requester cannot open) holds the Run at
`copyRestoreSealRefused` with nothing stopped. It stops each reviewed source writer and observes
its native stopped state before capturing the final backup. Only the selected source's final snapshot is verified
and restored. Current destination health precedes the reviewed Connect change;
the app deploy and health check follow that change. When the settled restore
reports that amcheck is missing, the existing Workflow review card presents
that warning after the current destination health check. That review is the
integrity decision; the cutover's own approval follows as a separate decision. A
saved approval choice can waive the cutover Ask but never this review, which is a
Workflow hold and not an Action. The Run applies the Connect change only after a
person completes the review. Source data stays
retained unless the person explicitly supplies a separate resource-retirement
request.

For a cross-Environment restore, `deploymentId` names the source capture receipt
under `source.origin`. The restore owner resolves the destination's active
generation independently; destination health uses that destination receipt.

A refusal before cutover offers a review that explicitly resumes the captured
source writers and abandons the Move. An uncertain child operation preserves its
receipt for recovery. After acknowledged or unknown cutover, the Run requires a
decision about the actual serving configuration; it never blindly restarts the
old writer or replays an unknown restore. Continuation uses the Workflow engine's
persisted invocations.

The **Move to another Machine** starter uses the serving repository commit or
the deployed stored Compose definition. It supports own-server apps without
Domains or local data. Before replacing the runtime Link, the controller opens
the selected serving receipt and Environment. Declared template databases, named
volumes, and shared bind mounts refuse the stateless move even when the caller
confirms there is no local data. For stored Compose the controller also refuses
declared anonymous volumes and writable host binds outside the stored source.
The serving receipt accounts for binds inside the stored source. The document
check allows explicit read-only mounts and system mounts such as temporary
filesystems and `/dev/null`. If a refused host bind holds no app data, mark it
`:ro` or set `read_only: true`, deploy the changes, and retry Move. Anonymous
volumes declared only by a container image are outside this check's visibility.
Repository Move checks the recorded data inventory. Eligible PostgreSQL
databases can use the data Move above.
Deploy any saved Compose changes before starting the stateless Move. If the
stored definition differs from the serving receipt, the Move refuses and keeps
the original runtime Link. The source stays online until the destination is
verified healthy.

## Database size observations (0.3 development)

`acquireDataServicePage` exposes `items[].databaseSizes`, keyed by the declared
service. The size-only `deployments.data.size` host read replaces the former
generic SQL path for this deployment feature; its input contains no SQL.
`readDeploymentDatabaseSizesV1` owns the projection and calls this semantic
read. The native deployment host uses its existing admission and calls the shared
engine operation in process. This deployment feature remains available with the
optional workbench disabled. The shared engine statistics compiler owns size SQL and decoding;
the projection retains growth and unavailable outcomes. PostgreSQL uses
`pg_database_size` for the connected database; MySQL sums the engine-reported
table data and index lengths.
The available size carries `measurement: database_bytes | table_bytes_estimate`.
A Saved Connection created through `happier.database/actions/targets/connect`
can name the exact linked database in `target`. The existing deployment reader
admits that link and selects its credential-free endpoint. The Saved Connection
stores that endpoint with its Saved Secret reference. Reopening binds the login
only to the captured address, using the same provider TLS decision as the link
and its managed Backup. Its descriptor carries the captured `endpointTrust`, so
Workbench shows the same encrypted-but-not-verified notice. A connection created
without a link uses the normal engine connection options. MySQL reports an
unauthenticated TLS handshake as `database_connection_unavailable` with native
code `HANDSHAKE_SSL_ERROR`.

MySQL table statistics are [approximate for InnoDB](https://dev.mysql.com/doc/refman/8.0/en/information-schema-tables-table.html).
These are engine measurements, not backup archive sizes. Unsupported engines,
missing role setup and failed/incomplete reads carry explicit unavailable reasons.

A demanded page reads placement headers once per Environment containing supported
databases and executes one query per supported service. Non-database and unsupported
rows cause no placement or native reads. No Artifact detail fanout, timer, new
credential scope, history store or server-readable database content is added.
The existing page controller retains the prior sample in its Account lifetime.
Growth reports signed bytes between two observations of the same service and
active deployment, with both timestamps; the first sample or a replaced deployment
reports `previous_sample_required`. This is not daily growth or durable history.
Database and Services composition consume these facts; UI composition remains
separate from this data contract.

## Native deployment from a Machine folder

The Create preview and Deploy Action resolve the owned WorkspaceRef on its Machine
and share the same capture. Source
admission selects Git's tracked working files and nonignored untracked files in a
worktree. A plain folder follows its `.gitignore` files. Both exclude `.git` and
`.env*` by default. The review shows the file count, bytes and excluded paths,
and identifies unsupported filesystem entries such as pipes, sockets and devices.
The folder intent and review report which rule excluded each file when known.
Earlier strict 0.3 readers need matching builds for the new review fields.
The Create preview carries the summary to the wizard Review before Confirm and
discards its temporary export. Deploy reviews a fresh capture and refuses if the
folder changes between Deploy review and execution. The workspace exporter carries
the selected manifest fingerprint through Deploy approval and Receipt.
Docker applies its context rules when it builds. The source
stage can be larger than Docker's eventual context, and review shows that size.
