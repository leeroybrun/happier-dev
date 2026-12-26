# Server At-Rest Sealing

[Encryption rules](encryption.md)

## Other stored-content bytes (0.3 development)

The server's `storage/storedContent.ts` owns lossless physical encoding for
SessionMessage and Session System Record envelopes, Session metadata and Agent
state, Machine metadata and daemon state, Automation Run results and Workflow
checkpoints, and Account settings snapshots. Canonical ciphertext is stored in
nullable byte siblings; read owners reconstruct the original domain envelope or
text before projecting it to clients. This does not decrypt content or add
server-side compression. Plain content and noncanonical historical spellings
retain their original representation.

JSON envelopes with only the ordinary encrypted discriminator and ciphertext
use JSON null alongside the bytes. Additional envelope fields, canonical text
serialization, and the Workflow cipher prefix remain in the original column as
a representation shell. Bare ciphertext text uses an empty text shell. Writers
clear the byte sibling when replacing byte-backed content with plain or
noncanonical text. The additive migrations do not rewrite historical rows.

Provider Account Usage History stores complete records with nested sealed
payloads, rather than root encrypted envelopes. Its payload remains unchanged;
it does not use a table-specific variant of the storage codec. The 0.2 upgrade
converter remains separately owned and consumes the same storage encoder for
the domains it converts. Old server binaries reading new byte-backed rows are
not a supported rollback direction.

## Server-side at-rest sealing

```mermaid
graph LR
    subgraph "Server-readable values"
        GH[GitHub OAuth]
        Tokens[Connected-service credentials]
        Settings[Plain account settings]
        Artifacts[Plain sensitive artifacts]
    end

    subgraph "Server"
        Secret[HANDY_MASTER_SECRET for legacy data and tokens]
        Signing[Auth signing keyring]
        AuthTokens[Signed auth tokens]
        Storage[Storage sealing keyring]
        KeyTree[KeyTree]
        Legacy[Legacy KeyTree]
        Encrypt[Encrypt]
    end

    DB[(Postgres)]

    Storage --> KeyTree --> Encrypt
    Signing --> AuthTokens
    Secret --> Legacy --> Encrypt
    GH & Tokens & Settings & Artifacts --> Encrypt --> DB

    style GH fill:#fff3e0
    style Tokens fill:#fff3e0
    style Settings fill:#fff3e0
    style Artifacts fill:#fff3e0
```

The server encrypts certain OAuth/service tokens and may seal selected plain-account
settings, connected-service credentials, and Artifact content at rest. These values
use a server-only KeyTree derived from the active storage sealing key; they are not end-to-end
encrypted. New ciphertext carries its key ID. The server also reads legacy ciphertext
derived from `HANDY_MASTER_SECRET` and ciphertext from listed previous storage keys.
An unknown key ID fails closed. Light Homes keep the keyring with their local data
and include it in server-state backups. Other deployments set `HAPPIER_SERVER_STORAGE_KEYRING`
from their secret manager before enabling new writes; when unset, the server continues
to write the legacy format for compatibility. Set `HAPPIER_SERVER_AUTH_KEYRING`
separately for new signed tokens. Its active key ID signs new tokens and listed previous
keys verify them during rotation. Light Homes retain both independent keyrings in
server-state backups. The Account-token verifier accepts kid-less signatures by
default. Once clients have migrated to keyed tokens, an operator can retire that
verification path with `HAPPIER_SERVER_AUTH_RETIRE_LEGACY_TOKENS=1` and an auth
keyring. Keep `HANDY_MASTER_SECRET` for legacy rows and tokens that still need it
and for two stable derivations that remain in use after the keyring cutover:

- Account Directory issuer keys remain stable because linked Homes pin the
  issuer's public key and use it to verify subsequent logins.
- Native password prelogin decoys remain stable across signing-key changes so
  that a change in routing or salt cannot reveal which addresses are enrolled.

The server opens sealed values
for authorized application use and returns canonical
plain envelopes, never the internal `sealed_v1`/`server_sealed` wrapper.

Happier Cloud requires both keyrings in the deployment configuration before
the server starts. Use distinct secrets for auth signing and storage sealing,
including retained keys. Self-hosted Homes can continue to use legacy
master-secret protection and get a startup warning when either keyring is absent.

Paired and keyless sign-ins can upgrade an active bearer once through the Home's
refresh bootstrap route. Thereafter, the device stores a separate opaque refresh
credential and uses it to renew a 24-hour access token without a sign-in screen.
`AccountSignIn` stores only the credential digest, generation, recent retired
digests, and a sealed copy of the current credential for a 60-second lost-response
retry. The sealed copy uses the storage keyring and is cleared after the grace
window. Reusing a retired credential outside that window revokes the sign-in;
an unknown credential does not. A sign-in unused for one year must authenticate
again. Existing bearers remain accepted during the upgrade window. In the 0.3 client,
optional refresh bootstrap starts after the Home connection is applied. Rotating
a bearer for the same signed sign-in retains the connection and admitted Account
encryption scope. Sign-out and replacement sign-ins still retire that scope.
Devices that retain the recovery secret instead receive a 30-day access token and
silently re-sign the key challenge when renewal is due. An expired bearer can
identify only a still-active sign-in during that signed renewal, so removing
the sign-in prevents the device from renewing it in place.

In 0.3 development, Direct Team recipient material for plain Accounts uses the
same credential sealing setting and storage owner as Saved Secrets. The at-rest
key binds the material to its resource, recipient Account, and source member.
When sealing is enabled, the server migration deploy rewrites retained raw
plain envelopes before recording the migration as applied. The deploy needs
the Home's existing at-rest key when it finds legacy material. E2EE recipient
material continues to use the recipient's encrypted envelope.

`none` stores the canonical plain representation directly in the database.
`server_sealed` reduces exposure of database files and backups that do not also include
the matching storage keyring or legacy master secret. It does not protect against a
compromised live server or an operator/process that can access both data and keys.

Backups that may contain server-sealed values need the exact matching storage keyring
and `HANDY_MASTER_SECRET` for legacy rows. Light-flavor backups preserve
`server-storage-keyring.json` and `handy-master-secret.txt`. A light Home that finds its
auth keyring but not its storage keyring doesn't start, so an incomplete restore never
gets a second storage key. New ciphertext carries
the active storage key ID. The server has no supported sweep to re-seal retained
values or verify that a previous key is unused. Keep every previous storage key
in the keyring and preserve the original `HANDY_MASTER_SECRET` for legacy sealed
values and tokens. Removing a key makes values sealed with it unreadable.

### Private deployment broker recovery (0.3 development)

The private broker pilot uses a dedicated database and an isolated
`SERVER_ROLE=worker` deployment. Only that worker holds the X-Wing private seed.
The installed Account client seals Vercel tokens and hosted database logins to
the public key before sending anything to Home. Home relays the envelope and
signed requests using a submission token. The broker executes enrolled Vercel
inspections, deployments and rollbacks, as well as scheduled SQL and native
analytics Data Views.

#### Provision and enroll

1. Provision the broker database on the isolation host. Give the worker its own
   database login with access to the broker tables. Deny Home API and ordinary
   worker identities network and database access to this store and its backups.
   Set `HAPPIER_PRIVATE_DEPLOYMENT_BROKER_DB_URL` only on the broker worker.
2. Start the server binary with `SERVER_ROLE=worker` and
   `HAPPIER_PRIVATE_DEPLOYMENT_BROKER_WORKER=1`. Set
   `HAPPIER_PRIVATE_DEPLOYMENT_BROKER_ID`, `HAPPIER_PRIVATE_DEPLOYMENT_BROKER_KEY_ID`,
   and `HAPPIER_PRIVATE_DEPLOYMENT_BROKER_KEY_FILE`. The file contains a
   canonical unpadded base64url encoding of a 32-byte random X-Wing seed. Mount
   it read-only for the broker service identity. Set
   `HAPPIER_PRIVATE_DEPLOYMENT_BROKER_PORT` for the worker's loopback listener.
   Terminate HTTPS on the isolation host and allow private network access to
   that HTTPS origin only for the broker submission services.
3. Set `HAPPIER_PRIVATE_DEPLOYMENT_BROKER_ACCEPT_TOKENS` on the worker to the
   space-separated `homeId=token` entries. Use each Home's verified server
   identity and a distinct base64url token from 32 random bytes. Replace any
   existing bare tokens with Home-bound entries before updating the broker.
   Set `HAPPIER_PRIVATE_DEPLOYMENT_BROKER_ORIGIN` and
   `HAPPIER_PRIVATE_DEPLOYMENT_BROKER_SUBMIT_TOKEN` on the corresponding Home.
   Use the private HTTPS origin without a path. Rotate service tokens
   separately from the broker wrapping key and client Account signer.
   To let the Broker make cloud computers, also set
   `HAPPIER_COMPUTE_PROVIDERS` and `HAPPIER_COMPUTE_PROVIDER_KEYS` on the worker
   with the same entry ids as on the Home. All entries must belong to the same
   operator. The Home sends only an id. The Broker uses its own key for it.
   This is all an encrypted Workflow with every device off needs. Steps 4 to 6 are
   for deployments and Data Views.
4. Verify the Account recovery public key, tenant and Project owner with the
   operator channel. Run the same worker in one-shot mode by setting
   `HAPPIER_PRIVATE_DEPLOYMENT_BROKER_PIN_FILE` to a JSON file with `binding`,
   `target`, `accountRecoveryPublicKey`, the
   signed Account PQ `enrollment`, and the operator-selected `proofLifetimeMs`.
   The operator sends the package printed by this invocation to the installed
   Account client through the trusted channel. Use the same package and broker
   pin for the proof lifetime. The worker checks issuance and expiry against
   its clock, so keep the worker and enrolled client clocks synchronized.
   For a plaintext Account scheduling a Data View, verify the Account and
   the installed app’s public key through that same operator channel. Set
   `dataViewSigningPublicKey` in place of `accountRecoveryPublicKey` and
   `enrollment`. The app keeps the signing seed in OS-protected storage,
   scoped to the Home and Account. The key authorizes only the pinned Data
   View target. A replacement device needs a new operator enrollment.
5. Pin the exact Vercel Source, repository, provider project and Environment.
   For a SQL View, pin the qualified connection and verified saved query
   revision and content digest. For a native analytics View, set `binding.projectId`
   to the Project Source ID and `target.environmentId` to the exact Environment
   ID. `binding.accountId` identifies the Account that owns and arms the View.
   Configure `HAPPIER_HOSTED_ANALYTICS_CLICKHOUSE_URL` on the isolated worker for
   native analytics runs.
6. Issue a replacement Vercel token or database login with the access needed
   for the reviewed effect. Revoke the Home-readable credential at its
   provider and remove the old Saved Secret. Enter the replacement through the
   installed client's private enrollment. Keep old Home backups subject to
   the handling required for their historical credential access.

#### Move GitHub webhook verification to the private broker

Use the installed Account client to enroll a replacement GitHub signing
secret. The operator pins the Account signing key, route, endpoint and
endpoint revision. Select the private Broker credential on the webhook and
use the operator package from the trusted channel. Replace the old secret at
GitHub. The installed client seals the replacement before Home relays it.

Home forwards the signed request body for verification. The broker binds
verification to the enrolled endpoint revision and computes the delivery
identity from the signed body. Moving delivery to a different target keeps the
same credential binding. Rotate or withdraw it through the installed client.
After withdrawal, a live endpoint accepts a fresh operator package for its
current revision. If the endpoint is retired, withdraw the original binding so
the broker erases its remaining secret.

#### Move a Cloud Search Console schedule to the private broker

Configure `HAPPIER_GSC_OAUTH_WEB_CLIENT` on the isolated worker. Set
`HAPPIER_PRIVATE_GSC_OAUTH_CALLBACK_URI` to the registered HTTPS callback and
`HAPPIER_PRIVATE_GSC_OAUTH_CALLBACK_PORT` to a separate loopback listener.
Route the public callback to that listener on the isolation host. Keep the
private broker submission origin behind its existing private ingress.

The operator pins the Account signing key, Site and Search Console property
and starts the `gsc-oauth` enrollment. Complete the provider authorization
through that enrollment link. In the installed Workflow trigger editor,
review the private Search Console enrollment for the existing schedule.
The broker authorizes the signed schedule and its due occurrences. OAuth
exchange and refresh run on the isolated worker. Home receives the scoped
Search Console result for the existing Site.

#### Re-arm a scheduled Data View

Open the View in the installed Account client and renew Cloud Schedule consent
using the operator enrollment package. The signed arming binds the trigger,
schedule, View revision and exact query. For a funnel, open the View with its
concrete ordered steps before renewing. The broker runs the signed steps on
the pinned analytics partition. A run with missing or stale arming reports
`data_view_rearm_required`. Run matching Home and broker builds so they agree
on the private analytics partition request.

An existing alert or digest can reuse its current Channels consent and published
View revision. The installed client reviews the saved query, schedule and
calculation before signing the broker arm. Delivery still requires a current
Channels grant.

#### Recover an unconfirmed request

If a result cannot be confirmed, choose **Read the same result** in the open
form before its signed proof expires. The form resubmits that proof. The worker
returns the recorded inspection result when it can read it. For credential
changes, it recognizes the committed revision and sealed envelope, or the
withdrawn revision, and returns the acknowledgement so the form can update
its saved enrollment. If the form closes or the proof expires while the
result is uncertain, contact the operator to reconcile the binding.

Withdrawal uses the original binding and target from the enrollment package.
Renaming the selected Project Source leaves that binding available for
withdrawal. New inspections, enrollments, and rotations still require the
reviewed Source and pinned repository to match the package.

#### Recover from Strongbox

1. Record each broker key ID and private seed in the operator-controlled offline
   Strongbox vault. Store the database backups under separate access controls.
   Keep the broker key material out of Home, its deployment configuration, and
   its backups.
2. Restore the broker database into an isolated recovery environment. Retrieve
   the matching seed from Strongbox and mount it with read access limited to the
   broker service identity. Verify the derived public key against the enrollment
   record before accepting requests.
3. Run a synthetic enrolled inspection and replay its signed operation. Confirm
   that restoration preserves the binding and recorded settlement. Quarantine
   any restored credential whose operation history could have been lost. The
   operator must reconcile potentially consumed operations before resuming it.
4. Distribute the replacement public key through the enrollment channel and
   re-enroll protected credentials under the replacement key. Encrypted Workflows
   that make cloud computers stay sealed to the old key until they are saved again.
   Keep it readable by the worker with `HAPPIER_PRIVATE_DEPLOYMENT_BROKER_PREVIOUS_KEYS`,
   space-separated `keyId=/path/to/seed` entries, as long as such Workflows exist. On a
   self-hosted Home a new key turns each person's Allow off at their next save, so tell
   them the new fingerprint. Keep each retired
   seed offline while a supported database backup can still contain ciphertext
   sealed to it. Verify a restore with the replacement before retiring the old
   key from the supported recovery set.

## Other stored-content bytes (0.3 development)

The server's `storage/storedContent.ts` owns lossless physical encoding for
SessionMessage and Session System Record envelopes, Session metadata and Agent
state, Machine metadata and daemon state, Automation Run results and Workflow
checkpoints, and Account settings snapshots. Canonical ciphertext is stored in
nullable byte siblings; read owners reconstruct the original domain envelope or
text before projecting it to clients. This does not decrypt content or add
server-side compression. Plain content and noncanonical historical spellings
retain their original representation.

JSON envelopes with only the ordinary encrypted discriminator and ciphertext
use JSON null alongside the bytes. Additional envelope fields, canonical text
serialization, and the Workflow cipher prefix remain in the original column as
a representation shell. Bare ciphertext text uses an empty text shell. Writers
clear the byte sibling when replacing byte-backed content with plain or
noncanonical text. The additive migrations do not rewrite historical rows.

Provider Account Usage History stores complete records with nested sealed
payloads, rather than root encrypted envelopes. Its payload remains unchanged;
it does not use a table-specific variant of the storage codec. The 0.2 upgrade
converter remains separately owned and consumes the same storage encoder for
the domains it converts. Old server binaries reading new byte-backed rows are
not a supported rollback direction.

Accepted Workflow authorization preserves the sealed `requesterAccountContext` through persistence and settlement. Review settlement reopens that requester-scoped custody; it never substitutes the installed Account. This unreleased 0.3 shape requires matching Workflow producers and readers.
