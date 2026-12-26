import type { ActionExecutorContext } from '@happier-dev/protocol/actions/actionExecutor';
import { readHostReviewedChildOriginalAuthorizationV1 } from '@happier-dev/protocol/actions/executor/deploymentRoleChild';
import type { ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import type { ActionOperationAddressV1Schema } from '@happier-dev/protocol/actions/operations/addressV1';

/** Produced only by the original Action ingress after its complete root/effect
 * verification. An authorization object copied from another context is not proof. */
export type VerifiedExternalActionRequester = Readonly<{
    authorization: ExternalActionExecutionAuthorizationV1;
    isCurrent: () => Promise<boolean>;
    /** Original Deploy input opened by the scoped token ingress on this installation. */
    openedCiDeploymentRoot?: unknown;
    /** Exact Stop address opened and bound to this installation at ingress. */
    openedOperationCancelAddress?: ReturnType<typeof ActionOperationAddressV1Schema.parse>;
    /** The owner's share record doesn't name this person. It only narrows what the operation owner answers. */
    ownerShareUnlisted?: true;
}>;

const verifiedOriginalRequester = Symbol('verifiedOriginalActionRequester');
type VerifiedRequesterAuthorization = ExternalActionExecutionAuthorizationV1 & {
    [verifiedOriginalRequester]?: VerifiedExternalActionRequester;
};

/** Keep the ingress proof with its incumbent authorization when approval replay
 * rebuilds the Action context. Neither JSON nor a requester projection can mint it. */
export function retainVerifiedExternalActionRequester(
    proof: VerifiedExternalActionRequester,
): ExternalActionExecutionAuthorizationV1 {
    const authorization: ExternalActionExecutionAuthorizationV1 = { ...proof.authorization };
    for (const key of Reflect.ownKeys(proof.authorization)) {
        if (key === verifiedOriginalRequester) continue;
        const descriptor = Object.getOwnPropertyDescriptor(proof.authorization, key);
        if (descriptor) Object.defineProperty(authorization, key, descriptor);
    }
    Object.defineProperty(authorization, verifiedOriginalRequester, {
        value: { ...proof, authorization } satisfies VerifiedExternalActionRequester,
        enumerable: false,
    });
    return Object.freeze(authorization);
}

/** Read only the self-bound host proof retained by its original ingress owner. */
export function readRetainedVerifiedExternalActionRequester(
    authorization?: ExternalActionExecutionAuthorizationV1,
): VerifiedExternalActionRequester | undefined {
    const proof = (authorization as VerifiedRequesterAuthorization | undefined)?.[verifiedOriginalRequester];
    return proof?.authorization === authorization ? proof : undefined;
}

/** Read the original ingress proof of a reviewed child through its issuer. */
export function readContextRetainedVerifiedExternalActionRequester(
    context: ActionExecutorContext | undefined,
): VerifiedExternalActionRequester | undefined {
    return readRetainedVerifiedExternalActionRequester(context?.externalActionExecutionAuthorization)
        ?? readRetainedVerifiedExternalActionRequester(readHostReviewedChildOriginalAuthorizationV1(context));
}
