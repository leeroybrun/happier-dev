import { decodeBase64, encodeBase64 } from '@/encryption/base64';
import { MachineMetadata, MachineMetadataSchema } from '../domains/state/storageTypes';
import { EncryptionCache } from './encryptionCache';
import { Decryptor, Encryptor } from './encryptor';
import { decryptBase64Payloads } from './decryptBase64Payloads';
import { syncPerformanceTelemetry } from '../runtime/syncPerformanceTelemetry';
import { readCanonicalPaddedBase64DecodedLength } from '@happier-dev/protocol/crypto/base64';
import { AccessibleMachineAccessStoredReadV1Schema } from '@happier-dev/protocol/machines/machineAccessV1';
import { MachineKeyBasisStoredReadV1Schema } from '@happier-dev/protocol/machines/machineContentKeyTransitionV1';
import type { MachineEncryptionContextInput } from './encryption';
import { parseMachinePublishedMetadataV1, parseMachinePublishedDaemonStateV1, StoredMachinePublishedDaemonStateV1Schema, type MachinePublishedDaemonStateV1 } from '@happier-dev/protocol/machines/machinePublishedContentV1';

export function areMachineEncryptionContextInputsEqual(
    previous: MachineEncryptionContextInput | null | undefined,
    next: MachineEncryptionContextInput,
): boolean {
    return previous != null && previous.dataEncryptionKey === next.dataEncryptionKey
        && previous.expectedDataEncryptionKey === next.expectedDataEncryptionKey
        && previous.resourceMode === next.resourceMode && previous.accessState === next.accessState
        && (previous.installationId ?? null) === (next.installationId ?? null)
        && (previous.installationPublicKey ?? null) === (next.installationPublicKey ?? null)
        && (previous.contentPublicKeyFingerprint ?? null) === (next.contentPublicKeyFingerprint ?? null)
        && (previous.custodianAccountId ?? null) === (next.custodianAccountId ?? null)
        && (previous.accessRole ?? null) === (next.accessRole ?? null);
}

/** The recipient opening envelope and owner encoded-write identity have distinct jobs. */
export function readMachineEncryptionContextInput(
    machine: Readonly<{ dataEncryptionKey?: unknown; keyBasis?: unknown; access?: unknown; isShared?: boolean;
        installationId?: unknown; installationPublicKey?: unknown; contentPublicKeyFingerprint?: unknown }>,
    viewerAccountId: string | null,
    retained?: MachineEncryptionContextInput | null,
): MachineEncryptionContextInput {
    // Socket content hints are patches: omission does not withdraw an admitted
    // recipient envelope, owner basis or access context. Full-row reads omit
    // retained and continue to classify absent material at their own boundary.
    const dataEncryptionKey = 'dataEncryptionKey' in machine
        ? typeof machine.dataEncryptionKey === 'string' ? machine.dataEncryptionKey : null
        : retained?.dataEncryptionKey ?? null;
    const basis = machine.keyBasis !== undefined
        ? MachineKeyBasisStoredReadV1Schema.safeParse(machine.keyBasis)
        : null;
    const access = machine.access !== undefined
        ? AccessibleMachineAccessStoredReadV1Schema.safeParse(machine.access)
        : null;
    const identity = (key: 'installationId' | 'installationPublicKey' | 'contentPublicKeyFingerprint') => key in machine
        ? typeof machine[key] === 'string' ? machine[key] : null
        : retained?.[key] ?? null;
    return {
        dataEncryptionKey,
        installationId: identity('installationId'),
        installationPublicKey: identity('installationPublicKey'),
        contentPublicKeyFingerprint: identity('contentPublicKeyFingerprint'),
        custodianAccountId: access?.success ? access.data.custodian.accountId
            : machine.access !== undefined ? null : retained?.custodianAccountId ?? null,
        accessRole: access?.success ? access.data.role
            : machine.access !== undefined ? null : retained?.accessRole ?? null,
        ...(access?.success ? { resourceMode: access.data.resourceMode, accessState: access.data.accessState }
            : machine.access !== undefined || machine.isShared ? { accessState: 'unavailable' as const }
                : retained ? { resourceMode: retained.resourceMode, accessState: retained.accessState } : {}),
        expectedDataEncryptionKey: machine.keyBasis !== undefined
            ? basis?.success ? basis.data.dataEncryptionKey : undefined
            : retained ? retained.expectedDataEncryptionKey
                : machine.isShared || (machine.access !== undefined && (!access?.success || access.data.custodian.accountId !== viewerAccountId))
                    ? undefined
                    : dataEncryptionKey,
    };
}

export const MACHINE_ENCRYPT_RAW_ATTRIBUTION_EVENTS = {
    metadataWrite: 'sync.encryption.machine.encryptRaw.metadataWrite',
    scopedRpcSessionWrite: 'sync.encryption.machine.encryptRaw.scopedRpc.sessionWrite',
    scopedRpcOther: 'sync.encryption.machine.encryptRaw.scopedRpc.other',
} as const;

export type MachineEncryptRawAttributionEventName =
    (typeof MACHINE_ENCRYPT_RAW_ATTRIBUTION_EVENTS)[keyof typeof MACHINE_ENCRYPT_RAW_ATTRIBUTION_EVENTS];

export async function measureMachineEncryptRawAttribution<T>(
    attributionEventName: MachineEncryptRawAttributionEventName,
    encrypt: () => Promise<T>,
): Promise<T> {
    return await syncPerformanceTelemetry.measureAsync(
        attributionEventName,
        { items: 1 },
        encrypt,
    );
}

export class MachineEncryption {
    private machineId: string;
    private encryptor: Encryptor & Decryptor;
    private cache: EncryptionCache;

    constructor(
        machineId: string,
        encryptor: Encryptor & Decryptor,
        cache: EncryptionCache,
        private readonly isCurrent: () => boolean = () => true,
    ) {
        this.machineId = machineId;
        this.encryptor = encryptor;
        this.cache = cache;
    }

    private async decryptPayload(encrypted: string, decryptName: string): Promise<unknown> {
        const decryptFields = { items: 1 };
        // Retained reads accept the permissive byte decoder's Base64 spellings.
        // Forward only canonical ciphertext unchanged to stricter native decoders.
        if (readCanonicalPaddedBase64DecodedLength(encrypted) !== null) {
            const [value] = await decryptBase64Payloads(this.encryptor, [encrypted], { decryptName, decryptFields });
            return value;
        }
        const bytes = decodeBase64(encrypted, 'base64');
        const [value] = await syncPerformanceTelemetry.measureAsync(
            decryptName,
            decryptFields,
            async () => this.encryptor.decrypt([bytes]),
        );
        return value;
    }

    /**
     * Encrypt machine metadata
     */
    async encryptMetadata(metadata: MachineMetadata): Promise<string> {
        return syncPerformanceTelemetry.measureAsync(
            'sync.encryption.machine.encryptMetadata',
            { items: 1 },
            async () => {
                const encrypted = await this.encryptor.encrypt([parseMachinePublishedMetadataV1(metadata)]);
                return encodeBase64(encrypted[0], 'base64');
            },
        );
    }

    /**
     * Decrypt machine metadata with caching
     */
    async decryptMetadata(version: number, encrypted: string): Promise<MachineMetadata | null> {
        if (!this.isCurrent()) return null;
        // Check cache first
        const cached = this.cache.getCachedMachineMetadata(this.machineId, version);
        if (cached) {
            return cached;
        }

        // Decrypt if not cached
        try {
            const decrypted = await this.decryptPayload(encrypted, 'sync.encryption.machine.decryptMetadata');
            if (!this.isCurrent()) return null;
            if (!decrypted) {
                return null;
            }
            
            const parsed = MachineMetadataSchema.safeParse(decrypted);
            if (!parsed.success) {
                // This row is skipped. Keep the diagnostic in logs without a blocking development toast.
                console.info('Failed to parse machine metadata:', parsed.error);
                return null;
            }

            // Cache the result
            this.cache.setCachedMachineMetadata(this.machineId, version, parsed.data);
            return parsed.data;
        } catch (error) {
            console.error('Failed to decrypt machine metadata:', error);
            return null;
        }
    }

    /**
     * Encrypt daemon state
     */
    async encryptDaemonState(state: unknown): Promise<string> {
        return syncPerformanceTelemetry.measureAsync(
            'sync.encryption.machine.encryptDaemonState',
            { items: 1 },
            async () => {
                const encrypted = await this.encryptor.encrypt([parseMachinePublishedDaemonStateV1(state)]);
                return encodeBase64(encrypted[0], 'base64');
            },
        );
    }

    /**
     * Decrypt daemon state with caching
     */
    async decryptDaemonState(version: number, encrypted: string | null | undefined): Promise<MachinePublishedDaemonStateV1 | null> {
        if (!this.isCurrent() || !encrypted) {
            return null;
        }

        // Check cache first
        const cached = this.cache.getCachedDaemonState(this.machineId, version);
        if (cached !== undefined) {
            return cached;
        }

        // Decrypt if not cached
        try {
            const decrypted = await this.decryptPayload(encrypted, 'sync.encryption.machine.decryptDaemonState');
            if (!this.isCurrent()) return null;
            const parsed = StoredMachinePublishedDaemonStateV1Schema.safeParse(decrypted);
            // A copy that can't be read isn't kept, so a readable copy of the same version still opens.
            if (!parsed.success) return null;
            this.cache.setCachedDaemonState(this.machineId, version, parsed.data);
            return parsed.data;
        } catch (error) {
            if (!this.isCurrent()) return null;
            console.error('Failed to decrypt daemon state:', error);
            return null;
        }
    }

    /**
     * Encrypt raw data using machine-specific encryption
     */
    async encryptRaw(data: any): Promise<string> {
        return syncPerformanceTelemetry.measureAsync(
            'sync.encryption.machine.encryptRaw',
            { items: 1 },
            async () => {
                const encrypted = await this.encryptor.encrypt([data]);
                return encodeBase64(encrypted[0], 'base64');
            },
        );
    }

    /**
     * Decrypt raw data using machine-specific encryption
     */
    async decryptRaw(encrypted: string): Promise<any | null> {
        try {
            const decrypted = await this.decryptPayload(encrypted, 'sync.encryption.machine.decryptRaw');
            return decrypted || null;
        } catch (error) {
            console.error('Failed to decrypt raw data:', error);
            return null;
        }
    }
}
