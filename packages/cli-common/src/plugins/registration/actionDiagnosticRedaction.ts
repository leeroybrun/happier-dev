import { projectTargetActionApprovalInput } from '@happier-dev/protocol/actions/targetActionApprovalInputProjection';
import type { JsonValue } from '@happier-dev/protocol/json/strictJsonValue';

import type { TargetActionDiagnosticConfidentiality } from './actionDiagnosticIssue.js';

export { projectTargetActionDiagnosticIssue, type TargetActionDiagnosticConfidentiality } from './actionDiagnosticIssue.js';

/** Classification stays with the declaration/SecretString approval owner. */
export function readTargetActionDiagnosticConfidentiality(
    input: unknown,
    secretInputPaths: readonly string[],
    retained?: TargetActionDiagnosticConfidentiality,
): TargetActionDiagnosticConfidentiality {
    const projection = projectTargetActionApprovalInput(input, secretInputPaths);
    if (!projection) throw new Error('Plugin invocation confidential input projection is unavailable');
    const nonStringPaths = projection.confidentialPaths.filter(path => {
        let value: unknown = input;
        for (const segment of path ? path.split('.') : []) {
            if (value === null || typeof value !== 'object') return false;
            value = Reflect.get(value, segment);
        }
        return typeof value !== 'string';
    });
    return {
        paths: [...new Set([...(retained?.paths ?? []), ...projection.confidentialPaths])],
        nonStringPaths: [...new Set([...(retained?.nonStringPaths ?? []), ...nonStringPaths])],
    };
}

/** Enroll the declaration/SecretString owner's confidential subtrees in a diagnostic redactor. */
export function registerTargetActionDiagnosticInput(
    input: JsonValue,
    secretInputPaths: readonly string[],
    registerText: (value: string) => void,
): TargetActionDiagnosticConfidentiality {
    const projection = readTargetActionDiagnosticConfidentiality(input, secretInputPaths);
    const confidentialPaths = new Set(projection.paths);
    if (confidentialPaths.size === 0) return projection;
    const pending: Array<Readonly<{ value: JsonValue; path: string; confidential: boolean }>> = [
        { value: input, path: '', confidential: confidentialPaths.has('') },
    ];
    while (pending.length) {
        const { value, path, confidential } = pending.pop()!;
        if (typeof value === 'string') {
            if (confidential) {
                registerText(value);
                registerText(JSON.stringify(value));
            }
        } else if (value !== null && typeof value === 'object') {
            for (const [key, child] of Object.entries(value)) {
                const childPath = path ? `${path}.${key}` : key;
                pending.push({ value: child, path: childPath,
                    confidential: confidential || confidentialPaths.has(childPath) });
            }
        }
    }
    return projection;
}
