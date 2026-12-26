import { createHash } from 'node:crypto';
import { readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod/mini';
import type { ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { ActionOperationSnapshotV1Schema } from '@happier-dev/protocol/actions/operations/v1';
import { isProjectWorkspaceSyncOpenActionV1, PROJECT_PREPARE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/projectActionIdsV1';
import { PROJECT_STARTER_CREATE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/specs/projectStartersActionIdsV1';
import { MACHINE_REACHABILITY_CONFIGURE_ACTION_ID_V1 } from '@happier-dev/protocol/machines/reachability/actionIdsV1';
import { isDeploymentBackupEvidenceActionIdV1, isDeploymentTargetLinkActionIdV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { RequesterWorkAttributionV1Schema } from '@happier-dev/protocol/machines/requesterWorkAttributionV1';
import { createStoredReadSchema } from '@happier-dev/protocol/json/storedReadSchema';
import { MACHINE_SETUP_APPLY_ACTION_ID_V1, MACHINE_SETUP_REMOVE_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { MachineSetupApplyResultV1Schema } from '@happier-dev/protocol/machines/setup/machineSetupOperationV1';
import { WorkflowRunIdV1Schema } from '@happier-dev/protocol/workflows/workflowIdsV1';
import { readOrCreateDeviceLocalSecretStorage } from '@/daemon/deviceLocalSecretStorage';
import { ensureProtectedLocalStateDirectorySync, ensureProtectedLocalStateFileSync,
    readProtectedLocalStateFileSync } from '@/utils/fs/protectedLocalState';
import { writeJsonAtomicSync } from '@/utils/fs/writeJsonAtomicSync';
import { logger } from '@/ui/logger';

const ReceiptSchema = z.strictObject({
    version: z.literal(1), snapshot: ActionOperationSnapshotV1Schema, inputIdentity: z.string(),
    preparedInput: z.optional(z.string()),
    deploymentChildIdentity: z.optional(z.string()),
    requesterWorkAttributionV1: z.optional(RequesterWorkAttributionV1Schema),
    setupRestartResult: z.optional(MachineSetupApplyResultV1Schema),
    setupRestartRuntimeId: z.optional(z.string()),
    setupRestartJournalAccess: z.optional(z.enum(['readable', 'denied'])),
    setupRunId: z.optional(WorkflowRunIdV1Schema),
});
const ReceiptReadSchema = createStoredReadSchema(ReceiptSchema);
const EnvelopeReadSchema = createStoredReadSchema(z.strictObject({ version: z.literal(1), ciphertext: z.string() }));
export type RetainedProjectOpenReceipt = Readonly<z.infer<typeof ReceiptSchema>>;
type ActionOperationReceiptKind = 'ordinary' | 'setup-restart' | 'combined-setup' | 'project-starter';

/** Only the operation store decides lifecycle and retention; this is its disk adapter.
 * The historical module name and encryption purpose preserve existing Open receipts. */
export type ProjectOpenReceiptPersistence = Readonly<{
    retained: readonly RetainedProjectOpenReceipt[];
    save(receipt: RetainedProjectOpenReceipt): void;
    remove(operationId: string, kind: ActionOperationReceiptKind): void;
}>;

export class ProjectOpenReceiptPersistenceError extends Error {
    readonly failure: ActionExecuteFailure;

    constructor(readonly storagePhase: 'open' | 'write', readonly effectAttempted: boolean,
        setupOperation?: Readonly<{ operationId: string; runId: string }>) {
        const error = storagePhase === 'open'
            ? 'Action operation receipt storage could not be opened on this Machine'
            : 'Action operation receipt could not be saved on this Machine';
        const failure: ActionExecuteFailure = { ok: false, error, effectAttempted,
            errorCode: effectAttempted ? 'action_outcome_unknown' : 'action_not_admitted',
            ...(setupOperation ? { details: { setupOperation } } : {}) };
        super(error, { cause: failure });
        this.name = 'ProjectOpenReceiptPersistenceError';
        this.failure = failure;
    }
}

function entryName(operationId: string, kind: ActionOperationReceiptKind): string {
    // Older daemons ignore newer receipt kinds and can still open their existing receipts.
    return `${kind === 'ordinary' ? '' : `${kind}-`}${createHash('sha256').update(operationId).digest('hex')}.json`;
}

export function isSetupUserServiceRestartAction(actionId: string | undefined): boolean {
    return actionId === MACHINE_SETUP_APPLY_ACTION_ID_V1 || actionId === MACHINE_SETUP_REMOVE_ACTION_ID_V1;
}

export function resolveActionOperationReceiptKind(actionId: string | undefined,
    metadata?: Pick<RetainedProjectOpenReceipt, 'setupRestartResult' | 'setupRunId'>): ActionOperationReceiptKind | undefined {
    if (metadata?.setupRunId !== undefined) {
        return actionId === MACHINE_SETUP_APPLY_ACTION_ID_V1 && !metadata.setupRestartResult ? 'combined-setup' : undefined;
    }
    if (metadata?.setupRestartResult) return isSetupUserServiceRestartAction(actionId) ? 'setup-restart' : undefined;
    if (actionId === PROJECT_STARTER_CREATE_ACTION_ID_V1) return 'project-starter';
    return requiresActionOperationReceiptPersistence(actionId) ? 'ordinary' : undefined;
}

export function requiresActionOperationReceiptPersistence(actionId: string | undefined): boolean {
    return actionId === PROJECT_STARTER_CREATE_ACTION_ID_V1 || actionId === PROJECT_PREPARE_ACTION_ID_V1
        || isProjectWorkspaceSyncOpenActionV1(actionId)
        || actionId === MACHINE_REACHABILITY_CONFIGURE_ACTION_ID_V1
        || (actionId !== undefined && (isDeploymentBackupEvidenceActionIdV1(actionId) || isDeploymentTargetLinkActionIdV1(actionId)));
}

export async function prepareProjectOpenReceiptPersistence(input: Readonly<{
    directory: string; keyPath: string; accountId: string; machineId: string;
}>): Promise<ProjectOpenReceiptPersistence> {
    const storage = await readOrCreateDeviceLocalSecretStorage({ path: input.keyPath });
    const partition = createHash('sha256').update(JSON.stringify([input.accountId, input.machineId])).digest('hex');
    ensureProtectedLocalStateDirectorySync(input.directory, { authority: 'owned' });
    const directory = join(input.directory, partition);
    ensureProtectedLocalStateDirectorySync(directory, { authority: 'owned' });
    const retained = readdirSync(directory).filter(name => /^(?:(?:setup-restart|combined-setup|project-starter)-)?[a-f0-9]{64}\.json$/.test(name)).map(name => {
        const envelope = EnvelopeReadSchema.parse(JSON.parse(readProtectedLocalStateFileSync(join(directory, name))));
        const receipt = ReceiptReadSchema.parse(storage.openJson({ purpose: 'project_open_receipt', ciphertext: envelope.ciphertext }));
        // The partition belongs to the installed custodian. A shared Machine's
        // admitted requester can be a different Account; the store scopes reads.
        const kind = resolveActionOperationReceiptKind(receipt.snapshot.actionId, receipt);
        if (!kind || entryName(receipt.snapshot.operationId, kind) !== name
            || (receipt.setupRestartResult && receipt.setupRestartResult.operationId !== receipt.snapshot.operationId)
            || receipt.snapshot.scope.machineId !== input.machineId) {
            throw new ProjectOpenReceiptPersistenceError('open', false);
        }
        return receipt;
    });
    return {
        retained,
        save(receipt) {
            const kind = resolveActionOperationReceiptKind(receipt.snapshot.actionId, receipt);
            if (!kind) throw new Error('action_operation_unavailable');
            const path = join(directory, entryName(receipt.snapshot.operationId, kind));
            writeJsonAtomicSync(path, { version: 1,
                ciphertext: storage.sealJson({ purpose: 'project_open_receipt', value: receipt }) });
            ensureProtectedLocalStateFileSync(path, { authority: 'owned' });
        },
        remove(operationId, kind) {
            try { unlinkSync(join(directory, entryName(operationId, kind))); }
            catch (error) {
                // Expiry still applies in the operation owner; a failed deletion
                // leaves an expired encrypted file for the next startup to prune.
                if ((error as NodeJS.ErrnoException).code !== 'ENOENT') logger.warn('Could not prune an expired Action operation receipt');
            }
        },
    };
}
