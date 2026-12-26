import { ACCOUNT_SCOPED_BLOB_V2_PREFIX } from '@happier-dev/protocol/crypto/accountScopedCipherEnvelope';
import { clearRecoverySelectedResealHistory, createRecoverySelectedResealHistoryReader, type RecoverySelectedResealHistory } from '@happier-dev/protocol/auth/recoveryHistoryV1';
import { AccountEncryptionMaterialUnavailableError } from './accountEncryptionMaterialUnavailable';
import type { PublicShareReviewEncryptedEmailV1 } from '@happier-dev/protocol/sharing/storedContentPublicShareV1';
import { borrowRecoveryHistoryReader, type ScopedRecoveryHistoryReader, type SessionRecoveryHistoryRead } from './readScopedRecoveryHistory';
import { deriveAccountContentRootV2, deriveAccountXWingSeedV1, deriveDataKeySelfWrappingKeyV1, type ResourceDataKeyPurpose } from '@happier-dev/protocol/crypto/keyDerivation';
import type { isWorkflowQuestionConfirmedV1 } from '@happier-dev/protocol/workflows/workflowQuestionKeyV1';
import { deriveKey } from "@/encryption/deriveKey";
import {
    AES256Encryption,
    BoxEncryption,
    SecretBoxEncryption,
    Encryptor,
    Decryptor,
    Base64Decryptor,
    DEFAULT_AES_BATCH_CONCURRENCY_LIMIT,
    normalizeAesBatchConcurrencyLimit,
} from "./encryptor";
import { encodeHex } from "@/encryption/hex";
import { EncryptionCache } from "./encryptionCache";
import { DataKeyOpeningCancelledError, DataKeyOpenings } from './dataKeyOpenings';
import { createUiAccountKvCipher } from './accountKvCipher';
import { mapCryptoBatchWithYield } from "./cryptoBatchYield";
import { SessionEncryption } from "./sessionEncryption";
import { areMachineEncryptionContextInputsEqual, MachineEncryption } from "./machineEncryption";
import { encodeBase64, decodeBase64 } from "@/encryption/base64";
import sodium, { type LibsodiumKeyPair } from '@/encryption/libsodium.lib';
import { decryptBox, encryptBox } from "@/encryption/libsodium";
import { randomUUID } from '@/platform/randomUUID';
import { getRandomBytes } from '@/platform/cryptoRandom';
import { mergeAbortSignals, throwIfAborted } from '@/utils/runtime/abortSignals';
import { decodeEncryptedDataKeyEnvelopeV1Base64, ENCRYPTED_DATA_KEY_V1_BYTES, openEncryptedDataKeyEnvelopeV1, sealOwnResourceDataKeyEnvelopeV1 } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeV1';
import { ENCRYPTED_DATA_KEY_LEGACY_TAG, ENCRYPTED_DATA_KEY_OTHER_TAG, ENCRYPTED_DATA_KEY_SELF_TAG, readEncryptedDataKeyEnvelopeV1Base64Tag } from '@happier-dev/protocol/crypto/encryptedDataKeyEnvelopeFormatV1';
import { PairingContentRelinkRequiredError } from '@happier-dev/protocol/crypto/pairingProvisioning';
import { decryptSecretValueForAccount } from '@happier-dev/protocol/crypto/settingsSecretStringsV1';
import type { SecretStringV1 } from '@happier-dev/protocol/crypto/settingsSecretStringSchemasV1';
import { admitAccountWritePolicy, createAccountScopedBlobHistoryReader, openAccountScopedBlobCiphertext, openAccountScopedStoragePredecessor, type AccountScopedContentCryptoMaterial, type AccountScopedCryptoMaterial, type AccountScopedPredecessorHistorySource } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { decodePlainMachineStoredContent, isMachineDataEncryptionKeyTransferableV1, resolvePublishedMachineDataEncryptionKeyV1 } from '@happier-dev/protocol/machines/machineStoredContent';
import { admitMachineRowPlainMode, type AccountE2eeCustody } from '@happier-dev/sync-client/account/accountModeAdmission';
import { MachineContentKeyPreparationErrorV1, prepareMachineContentKeyV1, type MachinePublishedRowV1, type MachineContentKeyTransitionInputV1, type MachineContentKeyTransitionResultV1 } from '@happier-dev/protocol/machines/machineContentKeyTransitionV1';
import { syncPerformanceTelemetry } from '../runtime/syncPerformanceTelemetry';
import { createNativeCryptoWorker } from './nativeCryptoWorker/nativeCryptoWorker';
import { openOtherDataKeyEnvelopeBatch } from './nativeCryptoWorker/openOtherDataKeyEnvelopeBatch';
import {
    bytesToCryptoWorkerBase64,
    cryptoWorkerBase64ToBytes,
    estimateCryptoWorkerBatchBridgeBytes,
    estimateCryptoWorkerRawBytesBridgeBytes,
} from './nativeCryptoWorker/nativeCryptoWorkerBridgePayload';
import {
    type NativeCryptoWorkerRoutingInput,
    normalizeNativeCryptoWorkerRouting,
    runNativeCryptoWorkerBatch,
} from './nativeCryptoWorker/nativeCryptoWorkerRouting';
import {
    markNativeCryptoWorkerQueueActive,
    markNativeCryptoWorkerQueueQuiescent,
    NativeCryptoWorkerQueueCancelledError,
    runNativeCryptoWorkerQueuedBatch,
} from './nativeCryptoWorker/nativeCryptoWorkerQueue';
import { getDefaultNativeCryptoWorkerRouting } from './nativeCryptoWorker/nativeCryptoWorkerRoutingConfig';
import { recordNativeCryptoWorkerBridgeSerialization } from './nativeCryptoWorker/nativeCryptoWorkerTelemetry';
import { probeNativeCryptoWorkerCapabilities } from './nativeCryptoWorker/probeNativeCryptoWorkerCapabilities';
import {
    NATIVE_CRYPTO_WORKER_OPERATION,
    NativeCryptoWorkerUnavailableError,
    type CryptoWorkerScope,
    type CryptoWorkerWorkClass,
    type NativeCryptoWorker,
    type NativeCryptoWorkerCapability,
} from './nativeCryptoWorker/types';

/** Both App Account custodians use the platform crypto worker for optional review addresses. */
export async function openPublicShareReviewEmailsWithAvailableKeys(
    params: Parameters<typeof import('@happier-dev/protocol/sharing/storedContentPublicShareV1').openPublicShareReviewEmailsV1>[0],
): Promise<Array<string | null>> {
    const [{ openPublicShareReviewEmailsV1 }, { openContextualXWingBox }] = await Promise.all([
        import('@happier-dev/protocol/sharing/storedContentPublicShareV1'),
        import('./nativeCryptoWorker/openContextualXWingBox'),
    ]);
    return await openPublicShareReviewEmailsV1(params, async (input) => {
        try {
            return await openContextualXWingBox(input, params.signal);
        } catch (error) {
            throwIfAborted(params.signal);
            if (!(error instanceof NativeCryptoWorkerUnavailableError)) throw error;
            return null;
        }
    });
}

export type EncryptionScopeInput = Readonly<{
    accountId?: string;
    serverId?: string | null;
    /**
     * Names one Session for a generation capture: that Session's key replacement, rebind or
     * removal also ends the captured scope. Openings and native work ignore it.
     */
    sessionId?: string;
    /** New key delivery may use only the current Account binding. */
    currentDataKeyOnly?: boolean;
    recoveryHistory?: SessionRecoveryHistoryRead;
    signal?: AbortSignal;
    shouldContinue?: () => boolean;
    /** Explicit control demand must not wait for inventory envelope hydration. */
    workClass?: CryptoWorkerWorkClass;
}>;

export type DataKeyOpeningScopeInput = EncryptionScopeInput & Readonly<{
    /** A visible catalog can reuse the bound reader's verified ciphertext across pages. */
    catalogHistory?: true;
    /** Undefined explicitly restricts the opener to predecessor envelopes. */
    dataKeyPurpose: ResourceDataKeyPurpose | undefined;
}>;

export type SessionEncryptionScopeInput = EncryptionScopeInput & Readonly<{
    /** Rechecked after async opening and immediately before installing each Session. */
    isSessionCurrent?: (sessionId: string) => boolean;
    /** Whether a write may refresh this Session's key copy; only its owner's copy can be. */
    mayRefreshOwnKey?: (sessionId: string) => boolean;
}>;

/** Reseals the owner's own copy of a Session key that opened only through recovery history. */
export type OwnSessionKeyRefresh = Readonly<{ isOwed: () => boolean; run: () => Promise<boolean> }>;

export type MachineEncryptionContextInput = Readonly<{
    /** Envelope this viewer can open; distinct from the owner's write identity on shared rows. */
    dataEncryptionKey: string | null;
    expectedDataEncryptionKey: string | null | undefined;
    resourceMode?: 'plain' | 'e2ee';
    accessState?: 'ready' | 'key_pending' | 'refused' | 'unavailable';
    installationId?: string | null;
    installationPublicKey?: string | null;
    contentPublicKeyFingerprint?: string | null;
    custodianAccountId?: string | null;
    accessRole?: 'use' | 'manage' | null;
}>;

export type MachineEncryptionContext = MachineEncryptionContextInput & Readonly<{
    isCurrent: () => boolean;
}>;

const machineContextReadObservation = Symbol('machineContextReadObservation');
type MachineEncryptionContextEntry = MachineEncryptionContext & Readonly<{
    [machineContextReadObservation]?: object;
}>;

export type EncryptionGenerationScope = Readonly<{
    accountId: string;
    serverId: string | null;
    generation: number;
    /** Present when captured for one Session (`EncryptionScopeInput.sessionId`). */
    sessionId?: string;
    sessionGeneration?: number;
}>;

/**
 * The generation half of the Account encryption owner, named once so consumers depend on the pair
 * rather than redeclaring it.
 *
 * `Encryption` implements it. Any consumer that needs to know whether the key material it captured
 * is still the current material takes this, so nobody has to probe for the methods at runtime.
 */
export type EncryptionGenerationScopeAuthority = Readonly<{
    getCurrentEncryptionGenerationScope: (scope?: EncryptionScopeInput) => EncryptionGenerationScope;
    isCurrentEncryptionGenerationScope: (scope: EncryptionGenerationScope) => boolean;
}>;

/**
 * Capture one Account-encryption generation and keep its currentness decision at
 * the Account-encryption owner. Callers use the returned scope to bind async
 * work and the predicate at every effect boundary; they must not recreate the
 * account/server/generation comparison themselves.
 */
export function captureEncryptionGenerationCurrentness(
    authority: EncryptionGenerationScopeAuthority | null | undefined,
    scope: EncryptionScopeInput = {},
): Readonly<{
    capturedScope: EncryptionGenerationScope | null;
    isCurrent: () => boolean;
}> {
    const capturedScope = authority?.getCurrentEncryptionGenerationScope(scope) ?? null;
    return {
        capturedScope,
        isCurrent: () => capturedScope === null
            || authority?.isCurrentEncryptionGenerationScope(capturedScope) === true,
    };
}

export function isCapturedEncryptionGenerationScopeCurrent(
    authority: EncryptionGenerationScopeAuthority | null | undefined,
    capturedScope: EncryptionGenerationScope | null | undefined,
): boolean {
    return capturedScope == null
        || authority?.isCurrentEncryptionGenerationScope(capturedScope) === true;
}

type ResolvedEncryptionScope = Readonly<{
    accountId: string;
    serverId: string | null;
}>;

const DEFAULT_NATIVE_CRYPTO_WORKER_ACCOUNT_ID = 'local';

function nowMs(): number {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
        return performance.now();
    }
    return Date.now();
}
const NO_SERVER_SCOPE_KEY = '__local__';
const NO_KEY_FINGERPRINT = '__no_key__';

function normalizeScopeAccountId(value: string | undefined, fallback: string): string {
    const trimmed = String(value ?? '').trim();
    return trimmed || fallback;
}

function normalizeScopeServerId(value: string | null | undefined, fallback: string | null): string | null {
    if (value === undefined) return fallback;
    const trimmed = String(value ?? '').trim();
    return trimmed || null;
}

function getScopeKey(scope: ResolvedEncryptionScope): string {
    return `${scope.accountId}\u0000${scope.serverId ?? NO_SERVER_SCOPE_KEY}`;
}

function getDataKeyFingerprint(dataKey: Uint8Array | null): string {
    return dataKey ? encodeBase64(dataKey, 'base64') : NO_KEY_FINGERPRINT;
}

async function deriveContentKeyPair(masterSecret: Uint8Array): Promise<LibsodiumKeyPair> {
    const seed = await deriveKey(masterSecret, 'Happy EnCoder', ['content']);
    try {
        return sodium.crypto_box_seed_keypair(seed);
    } finally {
        seed.fill(0);
    }
}

/** The legacy recovery secret's content binding, without an Encryption runtime. */
export async function deriveContentPublicKey(masterSecret: Uint8Array): Promise<Uint8Array> {
    const pair = await deriveContentKeyPair(masterSecret);
    pair.privateKey.fill(0);
    return pair.publicKey;
}

/** The original Account content key retained by recovery history. */
export async function deriveLegacyAccountContentKey(masterSecret: Uint8Array): Promise<Uint8Array> {
    return (await deriveContentKeyPair(masterSecret)).privateKey;
}

export class Encryption {

    static async create(masterSecret: Uint8Array) {
        const contentKeyPair = await deriveContentKeyPair(masterSecret);

        // Derive anonymous ID
        const anonID = encodeHex((await deriveKey(masterSecret, 'Happy Coder', ['analytics', 'id']))).slice(0, 16).toLowerCase();

        // Create encryption
        return new Encryption(anonID, masterSecret, contentKeyPair);
    }

    static async createFromContentKeyPair(params: { publicKey: Uint8Array; machineKey: Uint8Array; contentRoot?: Uint8Array }) {
        // Best-effort: we don't have the original secret seed in dataKey mode.
        // Using machineKey as the legacy secret keeps legacy fallback deterministic while
        // ensuring content-key based encryption/decryption works.
        const fallbackKey = params.machineKey;
        const anonID = encodeHex((await deriveKey(fallbackKey, 'Happy Coder', ['analytics', 'id']))).slice(0, 16).toLowerCase();
        const contentKeyPair: LibsodiumKeyPair = { publicKey: params.publicKey, privateKey: params.machineKey };
        return new Encryption(anonID, fallbackKey, contentKeyPair, true, params.contentRoot?.slice());
    }

    static createForRotatedAccount(params: Readonly<{
        readContentRoot: () => Promise<Uint8Array>;
        readHistory?: ScopedRecoveryHistoryReader;
        contentKeyFingerprint?: string;
    }>): Encryption {
        return new Encryption('', null, null, false, undefined, params.readHistory, params.readContentRoot, params.contentKeyFingerprint);
    }

    private readonly fallbackEncryption: (Encryptor & Decryptor) | null;
    // Automation templates must be decryptable by the daemon across credential modes.
    // We always seal them with secretbox using the master secret (legacy) or machine key (dataKey).
    private readonly contentKeyPair: LibsodiumKeyPair | null;
    // The secret behind `fallbackEncryption`. Sessions opened without their own
    // data key are sealed with it, so it is also their input-equality material.
    private readonly masterSecret: Uint8Array | null;
    private readonly accountScopedCryptoMaterial: AccountScopedCryptoMaterial | null;
    private readonly rawAccountCipher: ReturnType<typeof createUiAccountKvCipher> | null;
    readonly anonID: string;
    get contentDataKey(): Uint8Array {
        if (!this.contentKeyPair) throw new AccountEncryptionMaterialUnavailableError('The current Account has no legacy content write key');
        return this.contentKeyPair.publicKey;
    }

    // Session and machine encryption management
    private sessionEncryptions = new Map<string, SessionEncryption>();
    private sessionKeyFingerprints = new Map<string, string>();
    private machineEncryptions = new Map<string, MachineEncryption>();
    private machineKeyFingerprints = new Map<string, string>();
    private machineEncryptionContexts = new Map<string, MachineEncryptionContextEntry>();
    private machineEncryptionOpenings = new Map<string, object>();
    // The Account encryption owner retains successful pure envelope work in the
    // same scope as in-flight work. This never grants access to a row; callers
    // still admit its mode, access and current envelope before requesting a key.
    private readonly historicalDataKeys = new WeakSet<Uint8Array>();
    private readonly dataKeyOpenings = new DataKeyOpenings(key => {
        const copy = key.slice();
        if (this.historicalDataKeys.has(key)) this.historicalDataKeys.add(copy);
        return copy;
    });
    private dataKeyOpeningRecipient: Uint8Array | undefined;
    private readonly accountMaterialLifetime = new AbortController();
    private rotatedContentRoot: Uint8Array | Promise<Uint8Array | undefined> | undefined;
    private accountMaterialCurrentness: () => boolean = () => true;
    private readingOnly = false;
    private ownSessionKeyRefresh: ((sessionId: string, dataKey: Uint8Array) => Promise<boolean>) | undefined;
    private readonly ownSessionKeyRefreshes = new WeakMap<Uint8Array, Promise<boolean>>();
    private cache: EncryptionCache;
    private aesBatchConcurrencyLimit = DEFAULT_AES_BATCH_CONCURRENCY_LIMIT;
    // Per-instance worker object. This is the cross-account fence: the queue registry
    // (`nativeCryptoWorkerQueue`) and the capability cache are both keyed by this object,
    // so two Encryption instances can never share a queue and no batch can ever mix two
    // accounts' items. Key material travels per item, never as worker state.
    private nativeCryptoWorker: NativeCryptoWorker = createNativeCryptoWorker();
    // Routing is resolved at construction, not by a call each new site must remember.
    private nativeCryptoWorkerRouting: NativeCryptoWorkerRoutingInput = getDefaultNativeCryptoWorkerRouting();
    private nativeCryptoWorkerAccountId = DEFAULT_NATIVE_CRYPTO_WORKER_ACCOUNT_ID;
    private nativeCryptoWorkerServerId: string | null = null;
    private nativeCryptoWorkerGenerations = new Map<string, number>();
    private sessionEncryptionScopes = new Map<string, ResolvedEncryptionScope>();
    // Per-Session reader generation. Kept (never deleted) so a removed-then-reinstalled
    // Session cannot return to a generation an earlier capture still holds.
    private sessionReaderGenerations = new Map<string, number>();

    private constructor(
        anonID: string,
        masterSecret: Uint8Array | null,
        contentKeyPair: LibsodiumKeyPair | null,
        private readonly useDataKeyFallback = false,
        private readonly pairedContentRoot?: Uint8Array,
        private readonly readRecoveryHistory?: ScopedRecoveryHistoryReader,
        private readonly loadRotatedContentRoot?: () => Promise<Uint8Array>,
        private readonly rotatedContentKeyFingerprint?: string,
    ) {
        this.anonID = anonID;
        this.contentKeyPair = contentKeyPair;
        this.dataKeyOpeningRecipient = contentKeyPair?.privateKey.slice();
        this.masterSecret = masterSecret;
        this.accountScopedCryptoMaterial = !masterSecret ? null : useDataKeyFallback
            ? { type: 'dataKey', machineKey: masterSecret }
            : { type: 'legacy', secret: masterSecret };
        // This legacy compatibility adapter is also used for device-local state.
        // Home mutations resolve a current Account storage context before choosing their writer.
        this.rawAccountCipher = this.accountScopedCryptoMaterial
            ? createUiAccountKvCipher('e2ee', this.accountScopedCryptoMaterial,
                { writePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }) })
            : null;
        this.fallbackEncryption = !masterSecret ? null : useDataKeyFallback
            ? new AES256Encryption(masterSecret, {
                nativeCryptoWorker: this.createNativeJsonDecryptWorkerBinding(),
            })
            : new SecretBoxEncryption(masterSecret, {
                nativeCryptoWorker: this.createNativeJsonDecryptWorkerBinding(),
            });
        this.cache = new EncryptionCache();
    }

    configureAesBatchConcurrencyLimit(limit: number): void {
        this.aesBatchConcurrencyLimit = normalizeAesBatchConcurrencyLimit(limit);
    }

    /** The authenticated Home owner supplies custody, not a key-presence verdict. */
    bindAccountMaterialCurrentness(isCurrent: () => boolean): void {
        this.accountMaterialCurrentness = isCurrent;
    }

    /** Kept keys of an Account that left E2EE open older Session content and never seal a new one. */
    restrictToReading(): void {
        this.readingOnly = true;
    }

    private isReadOnlyDataKey(dataKey: Uint8Array): boolean {
        return this.readingOnly || this.historicalDataKeys.has(dataKey);
    }

    private isAccountMaterialCurrent(): boolean {
        return !this.accountMaterialLifetime.signal.aborted && this.accountMaterialCurrentness();
    }

    /** The Account owner's step that reseals the owner's own copy of a Session key; answers whether that copy is current. */
    bindOwnSessionKeyRefresh(refresh: (sessionId: string, dataKey: Uint8Array) => Promise<boolean>): void {
        this.ownSessionKeyRefresh = refresh;
    }

    /** Opening and writing through the same retained reader share its in-flight refresh. */
    private async refreshOwnSessionKey(sessionId: string, dataKey: Uint8Array): Promise<boolean> {
        if (!this.historicalDataKeys.has(dataKey)) return true;
        let refresh = this.ownSessionKeyRefreshes.get(dataKey);
        if (!refresh) {
            if (!this.ownSessionKeyRefresh) return false;
            refresh = this.ownSessionKeyRefresh(sessionId, dataKey).finally(() => { this.ownSessionKeyRefreshes.delete(dataKey); });
            this.ownSessionKeyRefreshes.set(dataKey, refresh);
        }
        if (!await refresh) return false;
        this.historicalDataKeys.delete(dataKey);
        return true;
    }

    /** Credential withdrawal retires existing readers and pending pure openings together. */
    retireAccountMaterial(): void {
        this.accountMaterialLifetime.abort();
        this.pairedContentRoot?.fill(0);
        if (this.rotatedContentRoot instanceof Uint8Array) this.rotatedContentRoot.fill(0);
        this.rotatedContentRoot = undefined;
        this.dataKeyOpenings.clear();
        this.machineEncryptionContexts.clear();
        this.machineEncryptionOpenings.clear();
        this.machineEncryptions.clear();
        this.machineKeyFingerprints.clear();
        this.sessionEncryptions.clear();
        this.sessionKeyFingerprints.clear();
        this.sessionEncryptionScopes.clear();
        this.cache.clearAll();
    }

    configureNativeCryptoWorker(params: Readonly<{
        worker?: NativeCryptoWorker;
        routing?: NativeCryptoWorkerRoutingInput;
        scope?: CryptoWorkerScope;
    }>): void {
        if (params.worker) {
            this.nativeCryptoWorker = params.worker;
        }
        if (params.routing) {
            this.nativeCryptoWorkerRouting = params.routing;
        }
        if (params.scope) {
            const previousScope = this.resolveEncryptionScope();
            const scope = this.resolveEncryptionScope(params.scope);
            const previousScopeKey = getScopeKey(previousScope);
            const scopeChanged = previousScope.accountId !== scope.accountId || previousScope.serverId !== scope.serverId;
            if (scopeChanged && this.nativeCryptoWorkerGenerations.has(previousScopeKey)) {
                this.bumpGenerationForScope(previousScope);
            }
            this.nativeCryptoWorkerAccountId = scope.accountId;
            this.nativeCryptoWorkerServerId = scope.serverId;
            const generation = Math.max(0, Math.trunc(Number.isFinite(params.scope.generation) ? params.scope.generation : 0));
            const key = getScopeKey(scope);
            if (generation > this.getGenerationForScope(scope)) {
                this.dataKeyOpenings.deleteGeneration(`${key}\u0000${this.getGenerationForScope(scope)}`);
            }
            this.nativeCryptoWorkerGenerations.set(key, Math.max(this.nativeCryptoWorkerGenerations.get(key) ?? 0, generation));
        }
    }

    async warmNativeCryptoWorkerForDiagnostics(): Promise<NativeCryptoWorkerCapability | null> {
        return probeNativeCryptoWorkerCapabilities({
            worker: this.nativeCryptoWorker,
            capabilityCacheKey: this.nativeCryptoWorker,
            routing: this.nativeCryptoWorkerRouting,
            telemetry: syncPerformanceTelemetry,
        });
    }

    static markNativeCryptoWorkerQueueQuiescent(options: Readonly<{
        telemetryEnabled: boolean;
    }>): void {
        markNativeCryptoWorkerQueueQuiescent({
            telemetry: syncPerformanceTelemetry,
            telemetryEnabled: options.telemetryEnabled,
        });
    }

    static async markNativeCryptoWorkerQueueActive(options: Readonly<{
        telemetryEnabled: boolean;
        capabilityStalenessMs: number;
        revalidationTimeoutMs?: number;
        revalidateCapabilities?: () => Promise<void>;
    }>): Promise<void> {
        await markNativeCryptoWorkerQueueActive({
            telemetry: syncPerformanceTelemetry,
            telemetryEnabled: options.telemetryEnabled,
            capabilityStalenessMs: options.capabilityStalenessMs,
            revalidationTimeoutMs: options.revalidationTimeoutMs,
            revalidateCapabilities: options.revalidateCapabilities,
        });
    }

    getContentPrivateKey(): Uint8Array {
        if (!this.contentKeyPair) throw new AccountEncryptionMaterialUnavailableError('The current Account has no legacy content write key');
        return this.contentKeyPair.privateKey;
    }

    /** A copy for a trusted credential export. The caller clears it after wrapping. */
    async copyCurrentAccountContentRoot(): Promise<Uint8Array | undefined> {
        const rotatedRoot = await this.readRotatedContentRoot();
        if (!this.isAccountMaterialCurrent() || (this.loadRotatedContentRoot && !rotatedRoot)) return undefined;
        return this.deriveFromContentRoot(root => root.slice(), rotatedRoot);
    }

    /** Everybody can seal a question to this Account; only its current root derives the key of a real one. */
    async confirmsWorkflowQuestion(question: Omit<Parameters<typeof isWorkflowQuestionConfirmedV1>[0], 'contentRoot'>): Promise<boolean> {
        if (question.header.workflowQuestion === undefined) return true;
        // Loaded with the first question: it reads the whole approval request, which App start doesn't need.
        const { isWorkflowQuestionConfirmedV1: isConfirmed } = await import('@happier-dev/protocol/workflows/workflowQuestionKeyV1');
        const contentRoot = await this.copyCurrentAccountContentRoot() ?? null;
        try { return isConfirmed({ ...question, contentRoot }); } finally { contentRoot?.fill(0); }
    }

    /** Borrow authenticated predecessor custody only if current material cannot open the stored record. */
    createAccountContentHistoryReader(signal?: AbortSignal) {
        const fingerprint = this.rotatedContentKeyFingerprint;
        return fingerprint ? () => this.readAdmittedAccountResealHistory(fingerprint, signal) : undefined;
    }

    openStoredAccountSettingsSecret(input: SecretStringV1): string | null {
        if (!this.isAccountMaterialCurrent()) return null;
        const rotatedRoot = this.rotatedContentRoot instanceof Uint8Array ? this.rotatedContentRoot : undefined;
        return this.deriveFromContentRoot(
            contentRoot => decryptSecretValueForAccount(input, { type: 'contentRoot', contentRoot }),
            rotatedRoot,
        ) ?? null;
    }

    openStoredAccountSettings(ciphertext: string) {
        if (!this.isAccountMaterialCurrent()) return null;
        const settingsMaterial = this.accountScopedCryptoMaterial;
        const open = (material: AccountScopedContentCryptoMaterial) => openAccountScopedBlobCiphertext({
            kind: 'account_settings',
            source: 'trusted_stored_field',
            material,
            ciphertext,
        });
        if (ciphertext.startsWith(ACCOUNT_SCOPED_BLOB_V2_PREFIX)) {
            const rotatedRoot = this.rotatedContentRoot instanceof Uint8Array ? this.rotatedContentRoot : undefined;
            const opened = this.deriveFromContentRoot(contentRoot => open(
                settingsMaterial ? { ...settingsMaterial, contentRoot } : { type: 'contentRoot', contentRoot },
            ), rotatedRoot);
            if (opened !== undefined) return opened;
        }
        return settingsMaterial ? open(settingsMaterial) : null;
    }

    /** Fetched current Settings may be the first demand for the rotated Account key. */
    async openFetchedAccountSettings(ciphertext: string) {
        const fingerprint = this.rotatedContentKeyFingerprint;
        if (fingerprint && ciphertext.startsWith(ACCOUNT_SCOPED_BLOB_V2_PREFIX)
            && !(this.rotatedContentRoot instanceof Uint8Array)
            && !await this.borrowAdmittedRotatedContentRoot(fingerprint)) return null;
        return this.openStoredAccountSettings(ciphertext);
    }

    /** A finite Settings operation shares one authenticated predecessor read across its envelopes. */
    createStoredAccountSettingsReader(signal?: AbortSignal, predecessorHistory?: AccountScopedPredecessorHistorySource) {
        const fingerprint = this.rotatedContentKeyFingerprint;
        const history = createAccountScopedBlobHistoryReader(fingerprint
            ? predecessorHistory ?? (() => this.readAdmittedAccountResealHistory(fingerprint, signal))
            : undefined);
        const isCurrent = () => this.isAccountMaterialCurrent() && !signal?.aborted;
        return {
            open: async (ciphertext: string) => {
                if (!isCurrent()) return null;
                const current = await this.openFetchedAccountSettings(ciphertext);
                if (!isCurrent()) return null;
                if (current || !fingerprint) return current;
                const predecessor = await history.openPredecessor({ kind: 'account_settings', source: 'trusted_stored_field', ciphertext });
                return isCurrent() ? predecessor : null;
            },
            dispose: history.dispose,
        };
    }

    async openActionOperationSnapshotRaw(ciphertext: string): Promise<unknown | null> {
        if (!this.isAccountMaterialCurrent()) return null;
        const opening = {
            kind: 'action_operation_snapshot',
            source: 'trusted_stored_field',
            ciphertext,
        } as const;
        const open = (material: AccountScopedContentCryptoMaterial) => openAccountScopedBlobCiphertext({ ...opening, material });
        const rotatedFingerprint = this.rotatedContentKeyFingerprint;
        const opened = ciphertext.startsWith(ACCOUNT_SCOPED_BLOB_V2_PREFIX)
            ? this.deriveFromContentRoot(contentRoot => open({ type: 'contentRoot', contentRoot }), await this.readRotatedContentRoot())
            : this.accountScopedCryptoMaterial && open(this.accountScopedCryptoMaterial);
        if (!this.isAccountMaterialCurrent()) return null;
        if (opened) return opened.value;
        if (!rotatedFingerprint) return null;
        const predecessor = await openAccountScopedStoragePredecessor(opening,
            () => this.readAdmittedAccountResealHistory(rotatedFingerprint));
        return this.isAccountMaterialCurrent() ? predecessor?.value ?? null : null;
    }

    private resolveEncryptionScope(scope: EncryptionScopeInput = {}): ResolvedEncryptionScope {
        return {
            accountId: normalizeScopeAccountId(scope.accountId, this.nativeCryptoWorkerAccountId),
            serverId: normalizeScopeServerId(scope.serverId, this.nativeCryptoWorkerServerId),
        };
    }

    private getGenerationForScope(scope: ResolvedEncryptionScope): number {
        return this.nativeCryptoWorkerGenerations.get(getScopeKey(scope)) ?? 0;
    }

    private bumpGenerationForScope(scope: ResolvedEncryptionScope): void {
        this.dataKeyOpenings.deleteGeneration(`${getScopeKey(scope)}\u0000${this.getGenerationForScope(scope)}`);
        this.nativeCryptoWorkerGenerations.set(getScopeKey(scope), this.getGenerationForScope(scope) + 1);
    }

    getCurrentGeneration(accountId?: string, serverId?: string | null): number {
        return this.getGenerationForScope(this.resolveEncryptionScope({ accountId, serverId }));
    }

    getCurrentNativeCryptoWorkerScope(scope: EncryptionScopeInput = {}): CryptoWorkerScope {
        const resolved = this.resolveEncryptionScope(scope);
        return {
            accountId: resolved.accountId,
            serverId: resolved.serverId,
            generation: this.getGenerationForScope(resolved),
        };
    }

    getCurrentEncryptionGenerationScope(scope: EncryptionScopeInput = {}): EncryptionGenerationScope {
        const current = this.getCurrentNativeCryptoWorkerScope(scope);
        if (scope.sessionId === undefined) return current;
        return {
            ...current,
            sessionId: scope.sessionId,
            sessionGeneration: this.sessionReaderGenerations.get(scope.sessionId) ?? 0,
        };
    }

    isCurrentNativeCryptoWorkerScope(scope: CryptoWorkerScope): boolean {
        if (!this.isAccountMaterialCurrent()) return false;
        const current = this.getCurrentNativeCryptoWorkerScope({
            accountId: scope.accountId,
            serverId: scope.serverId,
        });
        return current.accountId === scope.accountId
            && current.serverId === scope.serverId
            && current.generation === scope.generation;
    }

    isCurrentEncryptionGenerationScope(scope: EncryptionGenerationScope): boolean {
        if (!this.isCurrentNativeCryptoWorkerScope(scope)) return false;
        return scope.sessionId === undefined
            || (this.sessionReaderGenerations.get(scope.sessionId) ?? 0) === scope.sessionGeneration;
    }

    private createNativeJsonDecryptWorkerBinding(
        scopeInput: EncryptionScopeInput = {},
        isReaderCurrent: () => boolean = () => true,
    ) {
        return {
            getWorker: () => this.nativeCryptoWorker,
            getRouting: () => this.nativeCryptoWorkerRouting,
            getScope: () => this.getCurrentNativeCryptoWorkerScope(scopeInput),
            isScopeCurrent: (scope: CryptoWorkerScope) => this.isCurrentNativeCryptoWorkerScope(scope) && isReaderCurrent(),
        };
    }

    //
    // Core encryption opening
    //

    private async withHistoricalSessionSecretboxKey<T>(
        isReaderCurrent: () => boolean,
        read: (key: Uint8Array, signal: AbortSignal) => Promise<T>,
        signal?: AbortSignal,
    ): Promise<T | null> {
        const readSecretbox = this.readRecoveryHistory?.readSecretbox;
        if (!readSecretbox || !isReaderCurrent()) return null;
        const cancellation = mergeAbortSignals([signal, this.accountMaterialLifetime.signal]);
        try {
            const root = await this.readRotatedContentRoot();
            if (!root || cancellation.signal.aborted || !isReaderCurrent()) return null;
            const key = await readSecretbox(cancellation.signal);
            if (!key) return null;
            try {
                if (cancellation.signal.aborted || !isReaderCurrent()) return null;
                const result = await read(key, cancellation.signal);
                return cancellation.signal.aborted || !isReaderCurrent() ? null : result;
            } finally {
                key.fill(0);
            }
        } finally {
            cancellation.dispose();
        }
    }

    /**
     * `isReaderCurrent` narrows the encryptor's native work to its own reader: a Session
     * encryptor stops when that Session's reader is replaced or removed, without moving
     * the Account generation that every other reader shares.
     */
    async openEncryption(
        dataEncryptionKey: Uint8Array | null,
        scopeInput: EncryptionScopeInput = {},
        isReaderCurrent?: () => boolean,
        refreshOwnKey?: () => Promise<boolean>,
    ): Promise<Encryptor & Decryptor & Partial<Base64Decryptor>> {
        if (!dataEncryptionKey) {
            const fallback = this.fallbackEncryption;
            if (fallback) return !this.readingOnly ? fallback : {
                encrypt: async () => { throw new AccountEncryptionMaterialUnavailableError('This historical resource is read-only'); },
                decrypt: (data, options) => fallback.decrypt(data, options),
            };
            // Only a scoped Session reader may use the recovery-only inner key.
            if (!isReaderCurrent) throw new AccountEncryptionMaterialUnavailableError('This legacy content requires historical custody');
            return {
                encrypt: async () => { throw new AccountEncryptionMaterialUnavailableError('This historical resource is read-only'); },
                decrypt: async (data, options) => {
                    if (data.length === 0) return [];
                    if (options?.historicalSessionDemand !== true) return data.map(() => null);
                    return await this.withHistoricalSessionSecretboxKey(isReaderCurrent,
                        (key, signal) => new SecretBoxEncryption(key).decrypt(data, { ...options, signal }),
                        options.signal) ?? data.map(() => null);
                },
            };
        }
        const cipher = new AES256Encryption(dataEncryptionKey, {
            batchConcurrencyLimit: this.aesBatchConcurrencyLimit,
            nativeCryptoWorker: this.createNativeJsonDecryptWorkerBinding(scopeInput, isReaderCurrent),
        });
        if (!this.isReadOnlyDataKey(dataEncryptionKey)) return cipher;
        return {
            encrypt: async data => {
                // The key stays the same, so the write goes on once the owner's own copy is current.
                if (await refreshOwnKey?.()) return await cipher.encrypt(data);
                throw new AccountEncryptionMaterialUnavailableError('This historical resource is read-only');
            },
            decrypt: cipher.decrypt.bind(cipher),
            decryptBase64: cipher.decryptBase64.bind(cipher),
        } satisfies Encryptor & Decryptor & Base64Decryptor;
    }

    //
    // Session operations
    //

    /**
     * Initialize sessions with their encryption keys
     * This should be called once when sessions are loaded
     */
    async initializeSessions(
        sessions: Map<string, Uint8Array | null>,
        scopeInput: SessionEncryptionScopeInput = {},
    ): Promise<EncryptionGenerationScope | null> {
        const scope = this.resolveEncryptionScope(scopeInput);
        const shouldContinue = () => (
            scopeInput.signal?.aborted !== true
            && scopeInput.shouldContinue?.() !== false
        );
        const pending: Array<Readonly<{
            sessionId: string;
            dataKey: Uint8Array | null;
            fingerprint: string;
            historicalReadOnly: boolean;
            ownKeyRefresh: OwnSessionKeyRefresh | undefined;
            encryptor: Encryptor & Decryptor;
            reader: { current: SessionEncryption | null };
        }>> = [];
        for (const [sessionId, dataKey] of sessions) {
            if (!shouldContinue()) return null;
            if (scopeInput.isSessionCurrent?.(sessionId) === false) continue;
            const fingerprint = getDataKeyFingerprint(dataKey);
            const existing = this.sessionEncryptions.get(sessionId);
            const existingFingerprint = this.sessionKeyFingerprints.get(sessionId);
            const previousScope = this.sessionEncryptionScopes.get(sessionId);
            const scopeChanged = previousScope
                ? previousScope.accountId !== scope.accountId || previousScope.serverId !== scope.serverId
                : false;
            // Skip only when both key and owner scope are unchanged; scope changes need a fresh native binding.
            const ownKeyRefresh: OwnSessionKeyRefresh | undefined = dataKey && this.historicalDataKeys.has(dataKey)
                && this.ownSessionKeyRefresh && scopeInput.mayRefreshOwnKey?.(sessionId) ? {
                    isOwed: () => this.historicalDataKeys.has(dataKey),
                    run: () => this.refreshOwnSessionKey(sessionId, dataKey),
                } : undefined;
            const historicalReadOnly = !ownKeyRefresh
                && (dataKey ? this.isReadOnlyDataKey(dataKey) : this.readingOnly || this.fallbackEncryption === null);
            if (existing && existingFingerprint === fingerprint && !scopeChanged
                && existing.historicalReadOnly === historicalReadOnly
                && existing.isOwnKeyRefreshOwed === (ownKeyRefresh !== undefined)) {
                continue;
            }

            // The encryptor's native work lives exactly as long as the reader installed below.
            const reader: { current: SessionEncryption | null } = { current: null };
            const encryptor = await this.openEncryption(
                dataKey,
                scope,
                () => reader.current !== null && this.sessionEncryptions.get(sessionId) === reader.current,
                ownKeyRefresh?.run,
            );
            if (!shouldContinue()) return null;

            pending.push({
                sessionId,
                dataKey,
                fingerprint,
                historicalReadOnly,
                ownKeyRefresh,
                encryptor,
                reader,
            });
        }

        // Opening may yield, so currentness is checked above before any mutation. Apply the
        // prepared replacements synchronously after that check. Installing, replacing or
        // rebinding a Session key changes no Account material, so it never moves the Account
        // generation: the replaced reader retires on its own (`SessionEncryption` currentness
        // and its encryptor's native work), and unrelated pending work (pure data-key openings,
        // other Sessions) keeps running. Only that Session's reader generation advances, which
        // ends captures taken for it (`sessionId`). The returned post-commit scope lets the caller
        // that caused the advance adopt it.
        for (const entry of pending) {
            if (scopeInput.isSessionCurrent?.(entry.sessionId) === false) continue;
            // Another initializer may have committed while this entry's encryptor was opening.
            // Re-read the installed reader at the synchronous commit boundary.
            const currentExisting = this.sessionEncryptions.get(entry.sessionId);
            const currentScope = this.sessionEncryptionScopes.get(entry.sessionId);
            if (currentExisting && this.sessionKeyFingerprints.get(entry.sessionId) === entry.fingerprint
                && currentExisting.historicalReadOnly === entry.historicalReadOnly
                && currentExisting.isOwnKeyRefreshOwed === (entry.ownKeyRefresh?.isOwed() ?? false)
                && currentScope?.accountId === scope.accountId && currentScope.serverId === scope.serverId) {
                continue;
            }
            if (currentExisting) {
                this.sessionReaderGenerations.set(entry.sessionId, (this.sessionReaderGenerations.get(entry.sessionId) ?? 0) + 1);
            }

            // Create and cache session encryption
            const sessionEnc: SessionEncryption = new SessionEncryption(
                entry.sessionId,
                entry.encryptor,
                this.cache,
                // Whichever secret actually seals this Session: its own data key,
                // or the account secret behind the fallback encryptor.
                entry.dataKey ?? this.masterSecret,
                // A retired/replaced reader must not refill the shared plaintext cache
                // when an already-running platform decrypt completes.
                () => this.sessionEncryptions.get(entry.sessionId) === sessionEnc,
                entry.historicalReadOnly,
                entry.dataKey === null && this.fallbackEncryption === null
                    ? read => this.withHistoricalSessionSecretboxKey(
                        () => this.sessionEncryptions.get(entry.sessionId) === sessionEnc, read)
                    : undefined,
                entry.ownKeyRefresh,
            );
            entry.reader.current = sessionEnc;
            this.sessionEncryptions.set(entry.sessionId, sessionEnc);
            this.sessionKeyFingerprints.set(entry.sessionId, entry.fingerprint);
            this.sessionEncryptionScopes.set(entry.sessionId, scope);

            // If the session key changed (often due to decryptEncryptionKey becoming available later),
            // clear cached decrypted session data so future reads use the updated encryptor.
            // Note: message cache is keyed only by messageId; encrypted messages that previously
            // failed to decrypt must not be permanently cached (handled in SessionEncryption).
            if (currentExisting) {
                this.cache.clearSessionCache(entry.sessionId);
            }
        }
        return this.getCurrentEncryptionGenerationScope({ ...scope, sessionId: scopeInput.sessionId });
    }

    /**
     * Get session encryption if it has been initialized
     * Returns null if not initialized (should never happen in normal flow)
     */
    getSessionEncryption(sessionId: string): SessionEncryption | null {
        return this.isAccountMaterialCurrent() ? this.sessionEncryptions.get(sessionId) || null : null;
    }

    /**
     * Remove session encryption from memory when a Session is deleted or its key
     * stops opening.
     *
     * Symmetric with `initializeSessions`: the removed reader retires on its own, only this
     * Session's reader generation advances, and the Account generation does not move. Returns
     * the post-commit scope for this Session so the caller that caused the advance can adopt
     * it; `null` when no reader was removed.
     */
    removeSessionEncryption(sessionId: string): EncryptionGenerationScope | null {
        const existing = this.sessionEncryptions.get(sessionId);
        const scope = this.sessionEncryptionScopes.get(sessionId);
        if (existing) {
            this.sessionReaderGenerations.set(sessionId, (this.sessionReaderGenerations.get(sessionId) ?? 0) + 1);
        }
        this.sessionEncryptions.delete(sessionId);
        this.sessionKeyFingerprints.delete(sessionId);
        this.sessionEncryptionScopes.delete(sessionId);
        // Also clear any cached data for this session
        this.cache.clearSessionCache(sessionId);
        return existing && scope ? this.getCurrentEncryptionGenerationScope({ ...scope, sessionId }) : null;
    }

    //
    // Machine operations
    //

    captureMachineEncryptionContext(machineId: string, input: MachineEncryptionContextInput): MachineEncryptionContext {
        const existing = this.machineEncryptionContexts.get(machineId);
        if (existing && areMachineEncryptionContextInputsEqual(existing, input)) return existing;
        this.removeMachineEncryption(machineId);
        const context: MachineEncryptionContext = {
            ...input,
            isCurrent: () => this.isAccountMaterialCurrent() && this.machineEncryptionContexts.get(machineId) === context,
        };
        this.machineEncryptionContexts.set(machineId, context);
        return context;
    }

    /** Atomically admit siblings of one physical observation without reviving a retired read. */
    captureMachineEncryptionContextForRead(machineId: string, input: MachineEncryptionContextInput, read: Readonly<{
        incumbent: MachineEncryptionContext | undefined;
        observation: object;
    }>): MachineEncryptionContext | null {
        const current = this.machineEncryptionContexts.get(machineId);
        if (current !== read.incumbent && current?.[machineContextReadObservation] !== read.observation) return null;
        const context = this.captureMachineEncryptionContext(machineId, input);
        if (context !== current) {
            // Non-enumerable so ordinary context/input copies cannot carry admission proof.
            // Unchanged observations never overwrite the first admitted read's provenance.
            Object.defineProperty(context, machineContextReadObservation, { value: read.observation });
        }
        return context;
    }

    getMachineEncryptionContext(machineId: string): MachineEncryptionContext | undefined {
        return this.machineEncryptionContexts.get(machineId);
    }

    /** Bind a pending list read to each incumbent selection, including absent entries. */
    captureMachineEncryptionContextRead(): (machineId: string) => boolean {
        const contexts = new Map(this.machineEncryptionContexts);
        return (machineId) => this.machineEncryptionContexts.get(machineId) === contexts.get(machineId);
    }

    getMachineDataEncryptionKey(machineId: string): string | null | undefined {
        return this.machineEncryptionContexts.get(machineId)?.expectedDataEncryptionKey;
    }

    removeMachineEncryption(machineId: string): void {
        this.machineEncryptionOpenings.delete(machineId);
        this.machineEncryptions.delete(machineId);
        this.machineKeyFingerprints.delete(machineId);
        this.cache.clearMachineCache(machineId);
    }

    /**
     * Initialize machines with their encryption keys
     * This should be called once when machines are loaded
     */
    async initializeMachines(
        machines: Map<string, Uint8Array | null>,
        unavailableMachineIds?: ReadonlySet<string>,
        options: Readonly<{ isMachineCurrent?: (machineId: string) => boolean }> = {},
    ): Promise<void> {
        if (!this.isAccountMaterialCurrent()) return;
        // Failed present envelopes are unavailable, never the null legacy-key
        // compatibility input. Retire their previous ciphers before any await.
        for (const machineId of unavailableMachineIds ?? []) {
            if (options.isMachineCurrent?.(machineId) === false) continue;
            this.removeMachineEncryption(machineId);
        }
        for (const [machineId, dataKey] of machines) {
            if (unavailableMachineIds?.has(machineId) || options.isMachineCurrent?.(machineId) === false) continue;
            const fingerprint = dataKey ? encodeBase64(dataKey, 'base64') : '__no_key__';
            const existing = this.machineEncryptions.get(machineId);
            const existingFingerprint = this.machineKeyFingerprints.get(machineId);
            // Skip if already initialized with the same key (or both missing).
            if (existing && existingFingerprint === fingerprint) {
                continue;
            }

            // Retire before platform opening yields; only this latest opening may install.
            this.removeMachineEncryption(machineId);
            const opening = {};
            this.machineEncryptionOpenings.set(machineId, opening);

            // Create appropriate encryptor based on data key
            const encryptor = await this.openEncryption(dataKey);
            if (!this.isAccountMaterialCurrent() || this.machineEncryptionOpenings.get(machineId) !== opening
                || options.isMachineCurrent?.(machineId) === false) continue;

            // Create and cache machine encryption
            const machineEnc = new MachineEncryption(
                machineId,
                encryptor,
                this.cache,
                () => this.machineEncryptions.get(machineId) === machineEnc,
            );
            this.machineEncryptions.set(machineId, machineEnc);
            this.machineKeyFingerprints.set(machineId, fingerprint);
        }
    }

    /**
     * Get machine encryption if it has been initialized
     * Returns null if not initialized (should never happen in normal flow)
     */
    getMachineEncryption(machineId: string): MachineEncryption | null {
        return this.isAccountMaterialCurrent() ? this.machineEncryptions.get(machineId) || null : null;
    }

    //
    // Raw Account JSON. Session/Machine fallback encryption is separately owned.
    //

    async encryptRaw(data: unknown): Promise<string> {
        return syncPerformanceTelemetry.measureAsync(
            'sync.encryption.account.encryptRaw',
            { items: 1 },
            async () => {
                if (!this.rawAccountCipher) throw new AccountEncryptionMaterialUnavailableError('Legacy Account writes are unavailable after rotation');
                return await this.rawAccountCipher.seal(data);
            },
        );
    }

    async decryptRaw(encrypted: string): Promise<any | null> {
        try {
            const opened = await syncPerformanceTelemetry.measureAsync(
                'sync.encryption.account.decryptRaw',
                { items: 1 },
                async () => this.rawAccountCipher?.open(encrypted),
            );
            return opened?.value ?? null;
        } catch (error) {
            return null;
        }
    }

    async decryptAutomationTemplateRaw(encrypted: string): Promise<any | null> {
        const material = this.accountScopedCryptoMaterial;
        if (!material) return null;
        return syncPerformanceTelemetry.measureAsync(
            'sync.encryption.account.decryptAutomationTemplateRaw',
            { items: 1 },
            async () => openAccountScopedBlobCiphertext({
                kind: 'automation_template_payload',
                material,
                ciphertext: encrypted,
                source: 'trusted_stored_field',
            })?.value ?? null,
        );
    }

    //
    // Data Encryption Key decryption
    //

    /** Same outcomes as `decryptEncryptionKeys`: null is a refusal, cancellation rejects. */
    async decryptEncryptionKey(encrypted: string, scope: DataKeyOpeningScopeInput) {
        if (scope.dataKeyPurpose && scope.workClass === 'interactive' && this.useDataKeyFallback && !this.pairedContentRoot
            && readEncryptedDataKeyEnvelopeV1Base64Tag(encrypted) === ENCRYPTED_DATA_KEY_SELF_TAG) {
            if (this.accountMaterialLifetime.signal.aborted || scope.signal?.aborted || scope.shouldContinue?.() === false) {
                throw new DataKeyOpeningCancelledError();
            }
            throw new PairingContentRelinkRequiredError();
        }
        const [decrypted] = await this.borrowDataKeyOpenings([encrypted], scope);
        return decrypted ?? null;
    }

    /** Owner material is transferable only when C40 rules out historical Account borrowing. */
    async readTransferableMachineDataKey(encrypted: string, scope?: EncryptionScopeInput): Promise<Uint8Array | null> {
        const key = await this.decryptEncryptionKey(encrypted, {
            ...scope, dataKeyPurpose: 'machine', workClass: 'interactive', currentDataKeyOnly: true,
        });
        if (!this.accountScopedCryptoMaterial) return key;
        return isMachineDataEncryptionKeyTransferableV1({ publishedDataEncryptionKey: encrypted,
            openedDataEncryptionKey: key, accountScopedMaterial: this.accountScopedCryptoMaterial }) ? key : null;
    }

    /** Decode exact owned legacy Machine rows without publishing a replacement. */
    beginLegacyMachineStoredContentRead(scope: EncryptionScopeInput = {}) {
        const rotatedFingerprint = this.rotatedContentKeyFingerprint;
        const history = createRecoverySelectedResealHistoryReader(rotatedFingerprint
            ? () => this.readAdmittedAccountResealHistory(rotatedFingerprint, scope.signal, scope.recoveryHistory)
            : undefined);
        const stillCurrent = () => this.isAccountMaterialCurrent() && scope.shouldContinue?.() !== false && !scope.signal?.aborted;
        return {
            read: async (ciphertext: string): Promise<unknown> => {
                if (!stillCurrent()) return null;
                const bytes = decodeBase64(ciphertext);
                const decrypt = async (codec: Decryptor) =>
                    (await codec.decrypt([bytes], { signal: scope.signal }))[0] ?? null;
                if (this.fallbackEncryption) {
                    const value = await decrypt(this.fallbackEncryption);
                    if (!stillCurrent()) return null;
                    if (value !== null) return value;
                }
                const predecessor = await history.read();
                if (!predecessor || !stillCurrent()) return null;
                const aesValue = await decrypt(new AES256Encryption(predecessor.legacyContentKey));
                if (!stillCurrent()) return null;
                if (aesValue !== null || !predecessor.legacySecretboxKey) return aesValue;
                const secretboxValue = await decrypt(new SecretBoxEncryption(predecessor.legacySecretboxKey));
                return stillCurrent() ? secretboxValue : null;
            },
            dispose: history.dispose,
        };
    }

    /** Thin crypto adapter to the same C40 lifecycle used by ApiClient. */
    async prepareMachineContentKey(params: Readonly<{
        machineId: string;
        custodianAccountId: string;
        /** Persisted Account mode admitted by the captured credential transport. */
        readAccountMode: () => Promise<'plain' | 'e2ee'>;
        /** This device's custody of the Account keys; an own row's plain mode is admitted with it. */
        accountE2eeCustody: AccountE2eeCustody;
        accountRecipient?: Parameters<typeof prepareMachineContentKeyV1>[0]['accountRecipient'];
        observe: (signal?: AbortSignal) => Promise<MachinePublishedRowV1>;
        transition: (input: MachineContentKeyTransitionInputV1, signal?: AbortSignal) => Promise<MachineContentKeyTransitionResultV1<MachinePublishedRowV1>>;
        isCurrent: () => boolean;
        signal?: AbortSignal;
    }>): Promise<Readonly<{ row: MachinePublishedRowV1; encryptionMode: 'plain' | 'e2ee'; encryptionKey?: Uint8Array }>> {
        type Opened = Readonly<{ row: MachinePublishedRowV1; encryptionMode: 'plain' | 'e2ee'; encryptionKey?: Uint8Array; legacy?: boolean }>;
        const scope = { accountId: params.custodianAccountId, signal: params.signal, shouldContinue: params.isCurrent };
        const rotatedFingerprint = this.rotatedContentKeyFingerprint;
        const legacyReader = this.beginLegacyMachineStoredContentRead(scope);
        const decodeStored = async (opened: Opened, ciphertext: string): Promise<unknown> => {
            if (opened.encryptionMode === 'plain') return decodePlainMachineStoredContent(ciphertext);
            if (opened.legacy) return legacyReader.read(ciphertext);
            const codec = await this.openEncryption(opened.encryptionKey ?? null, scope);
            return (await codec.decrypt([decodeBase64(ciphertext)], { signal: params.signal }))[0] ?? null;
        };
        const targetMode = await params.readAccountMode();
        // The shared producer seals a current-format owner proposal from the admitted content root.
        // Rotated-only custody holds no predecessor Account material: the admitted root alone is its material.
        const contentRoot = this.deriveFromContentRoot(root => root.slice(), await this.readRotatedContentRoot());
        const accountMaterial = this.accountScopedCryptoMaterial;
        const material: AccountScopedContentCryptoMaterial | null = accountMaterial
            ? (contentRoot ? { ...accountMaterial, contentRoot } : accountMaterial)
            : contentRoot ? { type: 'contentRoot', contentRoot } : null;
        try {
            if (!material) throw new MachineContentKeyPreparationErrorV1('encryption_material_unavailable');
            // A historical owner key equals predecessor Account material, which content-root custody does not hold.
            const historicalKey = material.type === 'dataKey' ? material.machineKey
                : material.type === 'legacy' ? material.secret : null;
            return await prepareMachineContentKeyV1<Opened>({ ...params, targetMode, material,
                ...(material.type === 'dataKey' ? { dataKeyPublicKey: this.contentDataKey } : {}), randomBytes: getRandomBytes,
                open: async row => {
                    const openedKey = row.dataEncryptionKey ? await this.decryptEncryptionKey(row.dataEncryptionKey,
                        { ...scope, dataKeyPurpose: 'machine', workClass: 'interactive' }) : null;
                    const resolution = resolvePublishedMachineDataEncryptionKeyV1({ machine: row, openedDataEncryptionKey: openedKey,
                        expectedAccountMode: row.access?.resourceMode ?? row.storageMode ?? targetMode, viewerAccountId: params.custodianAccountId });
                    if (resolution.status === 'unavailable') throw new MachineContentKeyPreparationErrorV1('encryption_material_unavailable');
                    if (resolution.status === 'plain') {
                        try {
                            admitMachineRowPlainMode({ access: row.access, viewerAccountId: params.custodianAccountId, custody: params.accountE2eeCustody });
                        } catch {
                            throw new MachineContentKeyPreparationErrorV1('encryption_material_unavailable');
                        }
                    }
                    let opened: Opened;
                    if (resolution.status === 'plain') opened = { row, encryptionMode: 'plain' };
                    else if (resolution.status === 'e2ee') opened = { row, encryptionMode: 'e2ee', encryptionKey: resolution.dataKey };
                    else if (historicalKey || rotatedFingerprint) opened = { row, encryptionMode: 'e2ee',
                        ...(historicalKey ? { encryptionKey: historicalKey } : {}), legacy: true };
                    else throw new MachineContentKeyPreparationErrorV1('encryption_material_unavailable');
                    if ((row.metadata !== null && await decodeStored(opened, row.metadata) === null)
                        || (row.daemonState !== null && await decodeStored(opened, row.daemonState) === null)) throw new MachineContentKeyPreparationErrorV1('encryption_material_unavailable');
                    return opened;
                },
                decodeStored,
                encodeStored: async (key, value) => encodeBase64((await new AES256Encryption(key).encrypt([value]))[0]!),
            });
        } finally {
            legacyReader.dispose();
            contentRoot?.fill(0);
        }
    }

    /**
     * Opens data-key envelopes. Three distinct outcomes: a key; `null` for a completed
     * cryptographic refusal (this recipient cannot open it); and a rejection. A stopped
     * opening (caller signal or currentness, generation, recipient or Account material
     * change) rejects with `DataKeyOpeningCancelledError`, so it is never read as a
     * refusal; any other rejection is a runtime failure.
     */
    async decryptEncryptionKeys(encryptedValues: readonly string[], scopeInput: DataKeyOpeningScopeInput): Promise<Array<Uint8Array | null>> {
        return await this.borrowDataKeyOpenings(encryptedValues, scopeInput);
    }

    private async borrowDataKeyOpenings(
        encryptedValues: readonly string[],
        scopeInput: DataKeyOpeningScopeInput,
    ): Promise<Array<Uint8Array | null>> {
        if (encryptedValues.length === 0) return [];
        const currentRecipient = this.contentKeyPair?.privateKey;
        if (currentRecipient && !this.dataKeyOpeningRecipient?.every((byte, index) => byte === currentRecipient[index])) {
            this.dataKeyOpenings.clear();
            this.dataKeyOpeningRecipient = currentRecipient.slice();
        }
        const scope = this.getCurrentNativeCryptoWorkerScope(scopeInput);
        const recipient = this.dataKeyOpeningRecipient;
        const isScopeCurrent = () => this.isCurrentNativeCryptoWorkerScope(scope)
            && this.dataKeyOpeningRecipient === recipient
            && (!recipient || recipient.every((byte, index) => byte === currentRecipient?.[index]));
        const currentDataKeyOnly = this.readRecoveryHistory !== undefined && scopeInput.currentDataKeyOnly === true;
        const catalog = this.readRecoveryHistory !== undefined && scopeInput.catalogHistory === true;
        const custodyScope = currentDataKeyOnly ? '\u0000current' : catalog ? '\u0000catalog' : '';
        const scopeKey = `${getScopeKey(scope)}\u0000${scope.generation}\u0000${scopeInput.dataKeyPurpose ?? ''}${custodyScope}`;
        return await this.dataKeyOpenings.open(encryptedValues, {
            scopeKey, isScopeCurrent, signal: scopeInput.signal,
            shouldContinue: scopeInput.shouldContinue, workClass: scopeInput.workClass,
            open: (values, signal) => this.openDataKeyEnvelopes(values, {
                ...scope, signal, shouldContinue: isScopeCurrent, workClass: scopeInput.workClass,
                dataKeyPurpose: scopeInput.dataKeyPurpose, currentDataKeyOnly, recoveryHistory: scopeInput.recoveryHistory,
                catalogHistory: scopeInput.catalogHistory,
            }),
        });
    }

    private async openDataKeyEnvelopes(
        encryptedValues: readonly string[],
        scopeInput: DataKeyOpeningScopeInput,
    ): Promise<Array<Uint8Array | null>> {
        const purpose = scopeInput.dataKeyPurpose;
        const entries = encryptedValues.flatMap((encoded, index) => {
            const tag = readEncryptedDataKeyEnvelopeV1Base64Tag(encoded);
            return tag !== null && (purpose || tag === ENCRYPTED_DATA_KEY_LEGACY_TAG) ? [{ encoded, index, tag }] : [];
        });
        const opened: Array<Uint8Array | null> = encryptedValues.map(() => null);
        const scatter = (batch: typeof entries, keys: readonly (Uint8Array | null)[]) => {
            batch.forEach(({ index }, offset) => { opened[index] = keys[offset] ?? null; });
        };
        const cancellation = mergeAbortSignals([scopeInput.signal, this.accountMaterialLifetime.signal]);
        try {
            const batchScope = { ...scopeInput, signal: cancellation.signal };
            // A rotated runtime holds its legacy key only in scoped recovery history.
            const classic = entries.filter(({ tag }) => tag === ENCRYPTED_DATA_KEY_SELF_TAG
                || (tag === ENCRYPTED_DATA_KEY_LEGACY_TAG && !this.loadRotatedContentRoot));
            const other = entries.filter(({ tag }) => tag === ENCRYPTED_DATA_KEY_OTHER_TAG);
            if (classic.length > 0) {
                scatter(classic, await this.runDataKeyEnvelopeBatch(classic.map(({ encoded }) => encoded), batchScope, { kind: 'classic' }));
            }
            if (other.length > 0 && purpose) {
                scatter(other, await this.runDataKeyEnvelopeBatch(other.map(({ encoded }) => encoded), batchScope, { kind: 'other', purpose }));
            }

            if (scopeInput.workClass !== 'interactive' || scopeInput.currentDataKeyOnly
                || !this.readRecoveryHistory) return opened;
            const pending = entries.filter(({ index }) => !opened[index]);
            if (pending.length === 0) return opened;
            const root = await this.readRotatedContentRoot();
            if (!root || cancellation.signal.aborted || scopeInput.shouldContinue?.() === false) {
                throw new DataKeyOpeningCancelledError();
            }
            const recoveryRead = scopeInput.recoveryHistory ?? (scopeInput.catalogHistory
                ? this.readRecoveryHistory.catalogRead?.(this.accountMaterialLifetime.signal) : undefined);
            const history = await borrowRecoveryHistoryReader(this.readRecoveryHistory, recoveryRead, true)
                .readContent(root, cancellation.signal);
            try {
                if (cancellation.signal.aborted || scopeInput.shouldContinue?.() === false) {
                    throw new DataKeyOpeningCancelledError();
                }
                if (!history) return opened;
                const selfEnvelopes = pending.flatMap(({ encoded, tag, index }) => {
                    if (tag === ENCRYPTED_DATA_KEY_OTHER_TAG) return [];
                    const envelope = decodeEncryptedDataKeyEnvelopeV1Base64(encoded);
                    if (!envelope) return [];
                    if (tag === ENCRYPTED_DATA_KEY_SELF_TAG) return [{ envelope, index }];
                    opened[index] = openEncryptedDataKeyEnvelopeV1({ envelope, recipientSecretKeyOrSeed: history.legacyContentKey });
                    return [];
                });
                for (const [historyIndex, predecessorRoot] of history.predecessorContentRoots.entries()) {
                    if (!purpose) break;
                    const selfMisses = selfEnvelopes.filter(({ index }) => !opened[index]);
                    const otherMisses = other.filter(({ index }) => !opened[index]);
                    if (selfMisses.length === 0 && otherMisses.length === 0) break;
                    if (selfMisses.length > 0) {
                        const wrappingKey = deriveDataKeySelfWrappingKeyV1(predecessorRoot, purpose);
                        try {
                            for (const { envelope, index } of selfMisses) {
                                opened[index] = openEncryptedDataKeyEnvelopeV1({ envelope, selfWrappingKey: wrappingKey });
                            }
                        } finally { wrappingKey.fill(0); }
                    }
                    if (otherMisses.length > 0) {
                        scatter(otherMisses, await this.runDataKeyEnvelopeBatch(otherMisses.map(({ encoded }) => encoded), batchScope, {
                            kind: 'other', purpose, history: { root: predecessorRoot, index: historyIndex },
                        }));
                    }
                }
                for (const { index } of pending) {
                    const key = opened[index];
                    if (key) this.historicalDataKeys.add(key);
                }
                return opened;
            } finally {
                history?.legacyContentKey.fill(0);
                for (const predecessorRoot of history?.predecessorContentRoots ?? []) predecessorRoot.fill(0);
            }
        } finally { cancellation.dispose(); }
    }

    /** The rotated key is admitted once by the first real content demand. */
    private async readRotatedContentRoot(): Promise<Uint8Array | undefined> {
        if (!this.loadRotatedContentRoot || !this.isAccountMaterialCurrent()) return undefined;
        return await (this.rotatedContentRoot ??= this.loadRotatedContentRoot().then(root => {
            if (this.isAccountMaterialCurrent()) {
                this.rotatedContentRoot = root;
                return root;
            }
            root.fill(0);
            return undefined;
        }).catch(error => {
            this.rotatedContentRoot = undefined;
            throw error;
        }));
    }

    /** Borrows the read-only root for a finite operation. Only the Account owner clears it. */
    async borrowAdmittedRotatedContentRoot(fingerprint: string): Promise<Uint8Array | undefined> {
        if (this.rotatedContentKeyFingerprint !== fingerprint) return undefined;
        const root = await this.readRotatedContentRoot();
        return this.isAccountMaterialCurrent() ? root : undefined;
    }

    /** The X-Wing public key of this device's current Account content root. Own-Account sealing pins to it. */
    async readOwnAccountXWingPublicKey(): Promise<Uint8Array | undefined> {
        const rotatedRoot = await this.readRotatedContentRoot();
        if (this.loadRotatedContentRoot && !rotatedRoot) return undefined;
        const seed = this.deriveFromContentRoot(deriveAccountXWingSeedV1, rotatedRoot);
        if (!seed) return undefined;
        try {
            const { createXWingDraft11Recipient } = await import('@happier-dev/protocol/crypto/xWingDraft11');
            const recipient = await createXWingDraft11Recipient(seed);
            recipient.secretKey.fill(0);
            return this.isAccountMaterialCurrent() ? recipient.publicKey : undefined;
        } finally {
            seed.fill(0);
        }
    }

    async openPublicShareReviewEmails(emails: readonly (PublicShareReviewEncryptedEmailV1 | undefined)[],
        signal?: AbortSignal): Promise<Array<string | null>> {
        const cancellation = mergeAbortSignals([signal, this.accountMaterialLifetime.signal]);
        const checkCurrent = () => {
            throwIfAborted(cancellation.signal);
            if (!this.isAccountMaterialCurrent()) throw new DataKeyOpeningCancelledError();
        };
        let currentRoot: Uint8Array | undefined;
        try {
            checkCurrent();
            const rotatedRoot = await this.readRotatedContentRoot();
            checkCurrent();
            if (emails.some(email => email?.t === 'encrypted-other')) {
                currentRoot = this.deriveFromContentRoot(root => root.slice(), rotatedRoot);
            }
            const current = await openPublicShareReviewEmailsWithAvailableKeys({
                emails, legacyContentKey: this.contentKeyPair?.privateKey, contentRoots: currentRoot ? [currentRoot] : undefined,
                signal: cancellation.signal,
            });
            checkCurrent();
            if (!rotatedRoot || !this.readRecoveryHistory) return current;
            const pending = emails.map((email, index) => current[index] ? undefined : email);
            if (!pending.some(Boolean)) return current;
            const history = await this.readRecoveryHistory.readContent(rotatedRoot, cancellation.signal).catch(async (error: unknown) => {
                const { readHomeTransportFailure } = await import('@/sync/http/client');
                checkCurrent();
                if (!readHomeTransportFailure(error)) throw error;
                return null;
            });
            try {
                checkCurrent();
                if (!history) return current;
                const retained = await openPublicShareReviewEmailsWithAvailableKeys({
                    emails: pending, legacyContentKey: history.legacyContentKey,
                    contentRoots: history.predecessorContentRoots, signal: cancellation.signal,
                });
                checkCurrent();
                return current.map((address, index) => address ?? retained[index] ?? null);
            } finally {
                clearRecoverySelectedResealHistory(history);
            }
        } finally {
            currentRoot?.fill(0);
            cancellation.dispose();
        }
    }

    beginSessionRecoveryHistoryRead(): SessionRecoveryHistoryRead | undefined {
        return this.readRecoveryHistory?.beginSessionRead?.(this.accountMaterialLifetime.signal);
    }

    async readAdmittedAccountResealHistory(fingerprint: string, signal?: AbortSignal,
        scopedRead?: SessionRecoveryHistoryRead): Promise<RecoverySelectedResealHistory | null> {
        // Paired custody can open the same authenticated capsule with the current root.
        if (!this.readRecoveryHistory) return null;
        const cancellation = mergeAbortSignals([signal, this.accountMaterialLifetime.signal]);
        try {
            if (cancellation.signal.aborted) return null;
            const root = await this.borrowAdmittedRotatedContentRoot(fingerprint);
            if (!root || cancellation.signal.aborted) return null;
            const reader = borrowRecoveryHistoryReader(this.readRecoveryHistory, scopedRead);
            const history = await (reader.readSelected ?? reader.readContent)(root, cancellation.signal);
            if (this.isAccountMaterialCurrent() && !cancellation.signal.aborted) return history;
            clearRecoverySelectedResealHistory(history);
            return null;
        } finally {
            cancellation.dispose();
        }
    }

    private deriveFromContentRoot<T>(
        derive: (root: Uint8Array) => T,
        rotatedRoot?: Uint8Array,
    ): T | undefined {
        const admittedRoot = rotatedRoot ?? this.pairedContentRoot;
        if (admittedRoot) return derive(admittedRoot);
        if (this.useDataKeyFallback || !this.masterSecret) return undefined;
        const root = deriveAccountContentRootV2(this.masterSecret);
        try {
            return derive(root);
        } finally {
            root.fill(0);
        }
    }

    private async runDataKeyEnvelopeBatch(
        encryptedValues: readonly string[],
        scopeInput: DataKeyOpeningScopeInput,
        batch: Readonly<{ kind: 'classic' }> | Readonly<{
            kind: 'other';
            purpose: NonNullable<DataKeyOpeningScopeInput['dataKeyPurpose']>;
            history?: Readonly<{ root: Uint8Array; index: number }>;
        }>,
    ): Promise<Array<Uint8Array | null>> {
        return syncPerformanceTelemetry.measureAsync(
            'sync.encryption.account.decryptDataKey',
            { items: encryptedValues.length },
            async () => {
                const routing = normalizeNativeCryptoWorkerRouting(this.nativeCryptoWorkerRouting);
                const purpose = scopeInput.dataKeyPurpose;
                const otherPurpose = batch.kind === 'other' ? batch.purpose : undefined;
                const historicalRecipient = batch.kind === 'other' ? batch.history : undefined;
                const recipientSecretKeyOrSeed = this.contentKeyPair?.privateKey;
                let rotatedRoot: Uint8Array | undefined;
                if (this.loadRotatedContentRoot && !historicalRecipient) {
                    rotatedRoot = await this.readRotatedContentRoot();
                    if (!rotatedRoot || scopeInput.signal?.aborted || scopeInput.shouldContinue?.() === false) {
                        throw new DataKeyOpeningCancelledError();
                    }
                }
                // The worker queue dispatches every borrower of one purpose with its first borrower's
                // material, so that material never depends on which suites this batch holds.
                const selfWrappingKey = batch.kind === 'classic' && purpose
                    ? this.deriveFromContentRoot(root => deriveDataKeySelfWrappingKeyV1(root, purpose), rotatedRoot) : undefined;
                const otherSeed = otherPurpose ? this.deriveFromContentRoot(
                    deriveAccountXWingSeedV1, historicalRecipient?.root ?? rotatedRoot) : undefined;
                if (otherPurpose && !otherSeed) throw new PairingContentRelinkRequiredError();
                // One asymmetric envelope open per item: on a cold start with a large account this is
                // thousands of curve25519 scalar mults, so the pass releases the JS thread between
                // chunks instead of holding it for the whole batch.
                const referenceRun = async () => {
                    if (otherPurpose && otherSeed) {
                        const opened = await openOtherDataKeyEnvelopeBatch(encryptedValues.map(decodeEncryptedDataKeyEnvelopeV1Base64),
                            otherSeed, otherPurpose, { signal: scopeInput.signal, yieldOnMainThread: true });
                        return opened.map(bytes => bytes ? bytesToCryptoWorkerBase64(bytes) : null);
                    }
                    return mapCryptoBatchWithYield(encryptedValues, (value) => {
                        const envelope = cryptoWorkerBase64ToBytes(value);
                        if (!envelope) return null;
                        const opened = openEncryptedDataKeyEnvelopeV1({
                            envelope, recipientSecretKeyOrSeed, selfWrappingKey,
                        });
                        return opened ? bytesToCryptoWorkerBase64(opened) : null;
                    });
                };
                // No pre-gate here. `runNativeCryptoWorkerBatch` is the single owner of
                // "does this batch reach the worker", and a copy of half its thresholds
                // at this call site would take the JS path without the owner ever
                // recording which branch chose it.
                const carriedRecipient = otherSeed ?? recipientSecretKeyOrSeed;
                const payloadBytes = estimateCryptoWorkerBatchBridgeBytes(encryptedValues).totalBridgeBytes
                    + (carriedRecipient ? estimateCryptoWorkerRawBytesBridgeBytes(carriedRecipient).totalBridgeBytes : 0)
                    + (selfWrappingKey ? estimateCryptoWorkerRawBytesBridgeBytes(selfWrappingKey).totalBridgeBytes : 0);
                let capturedScope: CryptoWorkerScope | null = null;
                const result = await runNativeCryptoWorkerBatch<string | null>({
                    operation: NATIVE_CRYPTO_WORKER_OPERATION.decryptDataKeyEnvelopeV1,
                    opensXWing: otherPurpose !== undefined,
                    routing,
                    itemCount: encryptedValues.length,
                    payloadBytes,
                    capabilityCacheKey: this.nativeCryptoWorker,
                    probe: () => this.nativeCryptoWorker.probe(),
                    nativeRun: async (dispatchSignal) => {
                        const shouldMeasureSerialization = routing.telemetryEnabled && syncPerformanceTelemetry.isEnabled();
                        const serializeStartedAtMs = shouldMeasureSerialization ? nowMs() : 0;
                        let serializeMs = 0;
                        let bytesOut = 0;
                        const material = otherSeed ? {} : {
                            ...(recipientSecretKeyOrSeed
                                ? { recipientSecretKeyOrSeedBase64: bytesToCryptoWorkerBase64(recipientSecretKeyOrSeed) } : {}),
                            ...(selfWrappingKey ? { selfWrappingKeyBase64: bytesToCryptoWorkerBase64(selfWrappingKey) } : {}),
                        };
                        const other = otherPurpose && otherSeed
                            ? { recipientSeedBase64: bytesToCryptoWorkerBase64(otherSeed), purpose: otherPurpose }
                            : undefined;
                        const scope = this.getCurrentNativeCryptoWorkerScope(scopeInput);
                        capturedScope = scope;
                        const nativeItems = encryptedValues.map((envelopeBase64) => ({ envelopeBase64 }));
                        serializeMs = shouldMeasureSerialization ? Math.max(0, nowMs() - serializeStartedAtMs) : 0;
                        const refreshCancellation = () =>
                            scopeInput.shouldContinue?.() === false || scopeInput.signal?.aborted === true;
                        try {
                            if (refreshCancellation()) {
                                return nativeItems.map(() => null);
                            }
                            const items = await runNativeCryptoWorkerQueuedBatch({
                                owner: this,
                                operation: NATIVE_CRYPTO_WORKER_OPERATION.decryptDataKeyEnvelopeV1,
                                scope,
                                // The signed recovery history fixes the predecessor order for this Account binding.
                                purpose: otherPurpose ? `other:${otherPurpose}:${historicalRecipient?.index ?? 'current'}` : purpose,
                                maxBatchSize: routing.maxBatchSize,
                                items: nativeItems,
                                telemetry: syncPerformanceTelemetry,
                                telemetryEnabled: routing.telemetryEnabled,
                                signal: dispatchSignal,
                                // This borrower's currentness cancels only its own queued entries.
                                shouldContinue: scopeInput.shouldContinue,
                                workClass: scopeInput.workClass,
                                dispatch: async (queuedItems, context) => {
                                    // A shared queue outlives its first borrower. The queue
                                    // owns per-entry cancellation; dispatch only shares the
                                    // Account generation and this actual batch's signal.
                                    if (!this.isCurrentNativeCryptoWorkerScope(scope) || context.signal?.aborted === true) {
                                        return queuedItems.map(() => null);
                                    }
                                    const nativeResult = await this.nativeCryptoWorker.decryptDataKeyEnvelopeV1({
                                        scope,
                                        items: queuedItems,
                                        material,
                                        other,
                                        signal: context.signal,
                                        workClass: scopeInput.workClass,
                                        startupTimeoutMs: routing.timeoutMs,
                                    });
                                    if (nativeResult.status !== 'ok') {
                                        throw new Error('native data-key envelope decrypt batch did not complete');
                                    }
                                    return nativeResult.items;
                                },
                            });
                            bytesOut = estimateCryptoWorkerBatchBridgeBytes(items.filter((item): item is string => typeof item === 'string')).totalBridgeBytes;
                            return items;
                        } catch (error) {
                            // A borrower that stopped while queued is a stopped read, not a
                            // native failure that may degrade routing or fall back to JS.
                            if (error instanceof NativeCryptoWorkerQueueCancelledError && refreshCancellation()) {
                                return nativeItems.map(() => null);
                            }
                            throw error;
                        } finally {
                            if (routing.telemetryEnabled && syncPerformanceTelemetry.isEnabled()) {
                                recordNativeCryptoWorkerBridgeSerialization(syncPerformanceTelemetry, {
                                    operation: NATIVE_CRYPTO_WORKER_OPERATION.decryptDataKeyEnvelopeV1,
                                    items: nativeItems.length,
                                    bytesIn: payloadBytes,
                                    bytesOut,
                                    serializeMs,
                                });
                            }
                        }
                    },
                    referenceRun,
                    isScopeCurrent: () => capturedScope !== null && this.isCurrentNativeCryptoWorkerScope(capturedScope),
                    signal: scopeInput.signal,
                }).finally(() => {
                    selfWrappingKey?.fill(0);
                    otherSeed?.fill(0);
                });
                // A stopped batch (cancelled, stale scope, or a borrower that stopped while its
                // dispatch returned placeholder items) opened nothing: it is not a refusal.
                if (result.status !== 'ok' || scopeInput.shouldContinue?.() === false || scopeInput.signal?.aborted === true) {
                    throw new DataKeyOpeningCancelledError();
                }
                return result.items.map((value) => {
                    if (!value) return null;
                    const opened = cryptoWorkerBase64ToBytes(value);
                    // A native worker is trusted for speed, not for the fixed
                    // data-key contract: anything that is not exactly one data
                    // key never reaches the Session ciphers.
                    return opened?.length === ENCRYPTED_DATA_KEY_V1_BYTES ? opened : null;
                });
            },
        );
    }

    async encryptEncryptionKey(key: Uint8Array, {
        suite, purpose,
    }: Readonly<{ suite: 'legacy' | 'self'; purpose: ResourceDataKeyPurpose }>): Promise<Uint8Array> {
        return this.sealOwnResourceDataKey(key, { custody: suite === 'self' ? 'content-root' : 'predecessor', purpose });
    }

    async sealOwnResourceDataKey(key: Uint8Array, {
        custody, purpose,
    }: Readonly<{ custody: 'content-root' | 'predecessor'; purpose: ResourceDataKeyPurpose }>): Promise<Uint8Array> {
        return syncPerformanceTelemetry.measureAsync(
            'sync.encryption.account.encryptDataKey',
            { items: 1 },
            async () => {
                if (custody === 'content-root') {
                    const rotatedRoot = await this.readRotatedContentRoot();
                    const envelope = this.deriveFromContentRoot(contentRoot => sealOwnResourceDataKeyEnvelopeV1({
                        purpose, dataKey: key, contentRoot, randomBytes: getRandomBytes,
                    }), rotatedRoot);
                    if (!envelope) throw new PairingContentRelinkRequiredError();
                    return envelope;
                }
                return sealOwnResourceDataKeyEnvelopeV1({
                    purpose,
                    dataKey: key,
                    predecessorPublicKey: this.contentDataKey,
                    randomBytes: getRandomBytes,
                });
            },
        );
    }

    generateId(): string {
        return randomUUID();
    }
}
