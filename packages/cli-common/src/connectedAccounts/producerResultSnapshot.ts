import { ProviderModelDescriptorV1Schema } from '@happier-dev/protocol/models/descriptor';
import type { ConnectedAccountEstablishedRuntime, ConnectedAccountHealthResult as PluginConnectedAccountHealthResult, ConnectedAccountMaterialization as PluginConnectedAccountMaterialization, ConnectedAccountRuntimeEstablishedOperation, ConnectedAccountRuntimeEstablishedResult, ConnectedAccountRuntimeQuotaBase } from './establishedRuntimeTypes.js';

type PluginConnectedAccountRefreshResult = Awaited<ReturnType<ConnectedAccountEstablishedRuntime<object>['refresh']>>;
type PluginConnectedAccountRevocationResult = Awaited<ReturnType<ConnectedAccountEstablishedRuntime<object>['revoke']>>;
export type ConnectedAccountProducerResultErrorCode =
    | 'connected_account_producer_result_invalid'
    | 'connected_account_producer_result_stale';

export class ConnectedAccountProducerResultError extends Error {
    readonly code: ConnectedAccountProducerResultErrorCode;
    readonly operation: ConnectedAccountRuntimeEstablishedOperation['kind'];

    constructor(
        code: ConnectedAccountProducerResultErrorCode,
        operation: ConnectedAccountRuntimeEstablishedOperation['kind'],
    ) {
        super(
            code === 'connected_account_producer_result_stale'
                ? 'Connected-account established runtime target is no longer current'
                : 'Connected-account producer result is invalid',
        );
        this.name = 'ConnectedAccountProducerResultError';
        this.code = code;
        this.operation = operation;
    }
}


export function staleConnectedAccountProducerResult(
    operation: ConnectedAccountRuntimeEstablishedOperation['kind'],
): ConnectedAccountProducerResultError {
    return new ConnectedAccountProducerResultError(
        'connected_account_producer_result_stale',
        operation,
    );
}



type RedactConnectedAccountDiagnosticText = (value: string) => string;

type RedactConnectedAccountDiagnosticDetailsTask = Readonly<{
    input: unknown;
    assign(value: unknown): void;
}>;

/**
 * Project diagnostic text through the credential-redaction owner before it
 * leaves the invocation. Wire readers retain their own schema admission.
 */
function redactConnectedAccountDiagnosticDetails(
    value: unknown,
    redactText: RedactConnectedAccountDiagnosticText,
): unknown {
    let output: unknown;
    const tasks: RedactConnectedAccountDiagnosticDetailsTask[] = [{
        input: value,
        assign(next) {
            output = next;
        },
    }];
    while (tasks.length > 0) {
        const task = tasks.pop();
        if (!task) continue;
        if (typeof task.input === 'string') {
            const redacted = redactText(task.input);
            if (typeof redacted !== 'string') {
                throw new TypeError('Connected Account diagnostic redactor returned non-text');
            }
            task.assign(redacted);
            continue;
        }
        if (
            task.input === null
            || typeof task.input === 'boolean'
            || typeof task.input === 'number'
        ) {
            task.assign(task.input);
            continue;
        }
        if (Array.isArray(task.input)) {
            const redacted = new Array<unknown>(task.input.length);
            task.assign(redacted);
            for (let index = task.input.length - 1; index >= 0; index -= 1) {
                const valueAtIndex = task.input[index];
                tasks.push({
                    input: valueAtIndex,
                    assign(next) {
                        redacted[index] = next;
                    },
                });
            }
            continue;
        }
        if (typeof task.input !== 'object') {
            throw new TypeError('Connected Account diagnostic details are not JSON');
        }
        const redacted: Record<string, unknown> =
            Object.create(null) as Record<string, unknown>;
        task.assign(redacted);
        for (const key of Object.keys(task.input).reverse()) {
            const property = Object.getOwnPropertyDescriptor(task.input, key);
            if (!property || !('value' in property)) {
                throw new TypeError('Connected Account diagnostic details have a non-data property');
            }
            tasks.push({
                input: property.value,
                assign(next) {
                    Object.defineProperty(redacted, key, {
                        value: next,
                        enumerable: true,
                        writable: false,
                        configurable: false,
                    });
                },
            });
        }
    }
    return output;
}

function snapshotConnectedAccountDiagnostic(
    value: unknown,
    redactDiagnosticText?: RedactConnectedAccountDiagnosticText,
): Readonly<Record<string, unknown>> | null {
    try {
        const snapshot = structuredClone(value) as Readonly<Record<string, unknown>>;
        return Object.freeze({
            ...snapshot,
            ...(redactDiagnosticText === undefined ? {} : {
                ...(typeof snapshot.message === 'string' ? { message: redactDiagnosticText(snapshot.message) } : {}),
                ...(snapshot.details === undefined ? {} : {
                    details: redactConnectedAccountDiagnosticDetails(snapshot.details, redactDiagnosticText),
                }),
            }),
        });
    } catch {
        // An unavailable redaction projection must never publish credential text.
        return null;
    }
}

export function snapshotConnectedAccountAuthenticationResult(
    value: unknown,
    redactDiagnosticText?: RedactConnectedAccountDiagnosticText,
): unknown {
    if (value === null || typeof value !== 'object') return value;
    const result = value as Readonly<Record<string, unknown>>;
    const diagnostic = result.diagnostic === undefined ? undefined
        : snapshotConnectedAccountDiagnostic(result.diagnostic, redactDiagnosticText);
    if (diagnostic === null) throw new TypeError('Connected Account diagnostic redaction failed');
    return Object.freeze({
        ...result,
        ...(Array.isArray(result.scopes) ? { scopes: Object.freeze([...result.scopes]) } : {}),
        ...(result.scopeSelection === undefined ? {} : { scopeSelection: structuredClone(result.scopeSelection) }),
        ...(result.completionObservation === undefined ? {} : { completionObservation: structuredClone(result.completionObservation) }),
        ...(result.providerIdentity !== null && typeof result.providerIdentity === 'object' && !Array.isArray(result.providerIdentity)
            ? { providerIdentity: Object.freeze({ ...result.providerIdentity }) } : {}),
        ...(diagnostic === undefined ? {} : { diagnostic }),
    });
}

export function snapshotConnectedAccountEstablishedResult<
    TOperation extends ConnectedAccountRuntimeEstablishedOperation,
    TQuota extends ConnectedAccountRuntimeQuotaBase = ConnectedAccountRuntimeQuotaBase,
>(
    operation: TOperation,
    raw: unknown,
    options: Readonly<{
        quotaLeafUnavailable: boolean;
        redactDiagnosticText?: RedactConnectedAccountDiagnosticText;
    }>,
): ConnectedAccountRuntimeEstablishedResult<TOperation, TQuota> {
    // Runtime registration owns the SDK ABI. These values come from trusted
    // executable code; wire and persistence owners parse their own boundaries.
    if (options.quotaLeafUnavailable) return null as ConnectedAccountRuntimeEstablishedResult<TOperation, TQuota>;
    if (operation.kind === 'testConnection') {
        const result = raw as import('./establishedRuntimeTypes.js').ConnectedAccountConnectionTestResult;
        const redact = options.redactDiagnosticText ?? ((text: string) => text);
        return Object.freeze({ status: result.status,
            ...(result.reason === undefined ? {} : { reason: redact(result.reason) }),
            ...(result.code === undefined ? {} : { code: redact(result.code) }),
        }) as ConnectedAccountRuntimeEstablishedResult<TOperation, TQuota>;
    }
    if (operation.kind === 'materialize') {
        const result = raw as PluginConnectedAccountMaterialization;
        const scope = {
            ...(result.usageAccountScope === undefined ? {} : { usageAccountScope: result.usageAccountScope }),
            ...(result.secretValues === undefined ? {} : {
                secretValues: Object.freeze(result.secretValues.filter(value => typeof value === 'string' && value.length > 0)),
            }),
        };
        if (result.kind === 'files') {
            const modelContextWindows = result.modelContextWindows === undefined ? undefined : Object.fromEntries(
                Object.entries(result.modelContextWindows).flatMap(([id, value]) => {
                    const parsed = ProviderModelDescriptorV1Schema.shape.contextWindowTokens.safeParse(value);
                    return id.trim().length > 0 && parsed.success && parsed.data !== undefined ? [[id, parsed.data]] : [];
                }),
            );
            return Object.freeze({
                ...scope,
                kind: 'files',
                files: Object.freeze(Object.fromEntries(Object.entries(result.files)
                    .map(([id, bytes]) => [id, new Uint8Array(bytes)]))),
                ...(result.isolatedLaunchFiles ? {
                    isolatedLaunchFiles: Object.freeze(Object.fromEntries(Object.entries(result.isolatedLaunchFiles)
                        .map(([id, bytes]) => [id, new Uint8Array(bytes)]))),
                } : {}),
                ...(modelContextWindows ? { modelContextWindows: Object.freeze(modelContextWindows) } : {}),
            }) as ConnectedAccountRuntimeEstablishedResult<TOperation, TQuota>;
        }
        return Object.freeze(result.kind === 'httpHeaders'
            ? { ...scope, kind: result.kind, headers: Object.freeze({ ...result.headers }),
                ...(result.facts !== undefined ? { facts: Object.freeze({ ...result.facts }) } : {}),
                ...(result.expiresAt !== undefined ? { expiresAt: result.expiresAt } : {}) }
            : { ...scope, kind: result.kind, env: Object.freeze({ ...result.env }) }) as ConnectedAccountRuntimeEstablishedResult<TOperation, TQuota>;
    }
    if (operation.kind === 'quota' || operation.kind === 'recoveryCredits.read'
        || operation.kind === 'recoveryCredits.consume') {
        return structuredClone(raw) as ConnectedAccountRuntimeEstablishedResult<TOperation, TQuota>;
    }
    if (operation.kind === 'prepareScopeChange' && (raw as { status?: unknown }).status === 'accepted') {
        return structuredClone(raw) as ConnectedAccountRuntimeEstablishedResult<TOperation, TQuota>;
    }
    const result = raw as PluginConnectedAccountRefreshResult | PluginConnectedAccountHealthResult | PluginConnectedAccountRevocationResult;
    const diagnostic = result.diagnostic === undefined ? undefined
        : snapshotConnectedAccountDiagnostic(result.diagnostic, options.redactDiagnosticText);
    if (result.diagnostic !== undefined && diagnostic === null) {
        throw new TypeError('Connected Account diagnostic redaction failed');
    }
    return Object.freeze({
        ...result,
        ...('scopes' in result && result.scopes !== undefined ? { scopes: Object.freeze([...result.scopes]) } : {}),
        ...('providerIdentity' in result && result.providerIdentity !== null
            && typeof result.providerIdentity === 'object' && !Array.isArray(result.providerIdentity)
            ? { providerIdentity: Object.freeze({ ...result.providerIdentity }) } : {}),
        ...(diagnostic === undefined ? {} : { diagnostic }),
    }) as ConnectedAccountRuntimeEstablishedResult<TOperation, TQuota>;
}
