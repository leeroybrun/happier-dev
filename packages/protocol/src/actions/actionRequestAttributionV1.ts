import { deriveSessionMessageAuthorAccountIdV1 } from '../sessions/messages/sessionMessageAccountActorV1.js';
import { SessionInputAdmissionReceiptV1Schema, SessionInputAuthoritySchema } from '../sessions/messages/sessionInputAdmission.js';
import type { ExternalActionExecutionAuthorizationBindingV1 } from './externalActionApi.js';
import type { ActionExecutorContext } from './executor/types.js';
import type { ActionActorV1 } from './actionActorV1.js';
import { ActionRequestAttributionV1Schema, type ActionRequestAttributionV1 } from './actionRequestAttributionSchemaV1.js';
export { ActionRequestAttributionV1Schema, type ActionRequestAttributionV1 } from './actionRequestAttributionSchemaV1.js';
export { ActionActorV1Schema, ActionRequestRequesterV1Schema, type ActionActorV1 } from './actionActorV1.js';
import type { ActionId } from './actionIds.js';
import { isHomeAdmittedPresentUserHostInvocation, isPresentUserHostInvocation, isTypedTerminalCommand, readInitiatingActionCallerV1 } from './invocationAuthority.js';

/** Authenticated requester identity is independent of terminal consent authority. */
export function readAuthenticatedActionRequesterAccountIdV1(binding: ExternalActionExecutionAuthorizationBindingV1): string | null {
  return 'authentication' in binding
    && (binding.authentication.kind === 'account' || binding.authentication.kind === 'terminal')
    ? binding.accountId : null;
}

/** Immutable admitted Workflow cause, independent of the person who later approves the effect. */
export function readActionWorkflowOriginRunIdV1(context: ActionExecutorContext): string | undefined {
  return context.externalActionExecutionAuthorization?.binding.workflowActionOrigin?.runId
    ?? (context.actionCaller?.kind === 'workflowRun' && context.executionRunWorkflowRunId === context.actionCaller.runId
      ? context.actionCaller.runId : undefined);
}

/** Capture only host-authenticated provenance at the operation/effect owner's admission boundary. */
export function deriveActionActorV1(context: ActionExecutorContext, actionId: ActionId,
  witnessedApproval?: Readonly<Pick<NonNullable<ActionExecutorContext['presentUserApproval']>, 'decidingAccountId'>>): ActionActorV1 | undefined {
  const approval = witnessedApproval ?? context.presentUserApproval;
  if (approval) {
    const approver = approval.decidingAccountId;
    return approver ? { actorKind: 'person', accountId: approver } : undefined;
  }
  const original = context.approvedActionReplay?.origin;
  const caller = readInitiatingActionCallerV1(original?.caller ?? context.actionCaller);
  const requester = context.actionRequestAttributionV1 ? context.actionRequestAttributionV1.requester
    : caller?.kind === 'workflowRun' ? caller.authenticatedStarterV1?.requester : undefined;
  const onBehalfOf = requester ? { onBehalfOf: { ...requester } } : {};
  if (caller?.kind === 'session') return { actorKind: 'agent', sessionId: caller.sessionId, ...onBehalfOf };
  if (caller?.kind === 'workflowRun') return { actorKind: 'workflow', runId: caller.runId, ...onBehalfOf };
  if (caller?.kind === 'automationRun') return { actorKind: 'workflow', runId: caller.runId,
    automationId: caller.automationId, ...onBehalfOf };
  if (!caller || caller.kind === 'host') {
    const confirmation = context.presentUserConfirmation?.actionId === actionId ? context.presentUserConfirmation.accountId : undefined;
    const binding = context.externalActionExecutionAuthorization?.binding;
    const accountId = confirmation ?? (binding && (isHomeAdmittedPresentUserHostInvocation(context, actionId) || isTypedTerminalCommand(context, actionId))
      ? readAuthenticatedActionRequesterAccountIdV1(binding)
      : isPresentUserHostInvocation(context) ? context.runtimeAccountId : undefined);
    if (accountId) return { actorKind: 'person', accountId };
  }
  return undefined;
}

/** Who asked for the operation, independently of the person approving its effect. */
export function deriveActionRequestActorV1(context: ActionExecutorContext, actionId: ActionId): ActionActorV1 | undefined {
  const original = context.approvedActionReplay?.origin;
  const caller = readInitiatingActionCallerV1(original?.caller ?? context.actionCaller);
  if (!caller || caller.kind === 'host') {
    const cause = context.actionRequestAttributionV1;
    if (cause) return cause.requester ? { actorKind: 'person', accountId: cause.requester.accountId } : undefined;
    // A replay's current bearer/host belongs to its approver. An uncaptured original stays unknown.
    if (original) return undefined;
    const binding = context.externalActionExecutionAuthorization?.binding;
    if (binding) {
      const accountId = readAuthenticatedActionRequesterAccountIdV1(binding);
      return accountId ? { actorKind: 'person', accountId } : undefined;
    }
  }
  return deriveActionActorV1({
    ...context,
    presentUserApproval: undefined,
    actionCaller: caller,
  }, actionId);
}

/** Whether a cause is another person's than this Account's, by name or because Home says so without one. */
export function isFromAnotherPersonV1(cause: ActionRequestAttributionV1 | undefined, accountId: string | null | undefined): boolean {
  return Boolean(cause?.fromAnotherPerson || cause?.requester && cause.requester.accountId !== accountId);
}

/** Host attribution identifies the cause, not authority. Unknown people never become the Bot owner. */
export function isSharedRequesterActionV1(context: Readonly<{
  actionRequestAttributionV1?: ActionRequestAttributionV1; runtimeAccountId?: string;
}>): boolean {
  const cause = context.actionRequestAttributionV1;
  return Boolean(cause && context.runtimeAccountId
    && (!cause.requester || cause.requester.accountId !== context.runtimeAccountId));
}

type RequesterContext = Pick<ActionExecutorContext, 'externalActionExecutionAuthorization' | 'runtimeAccountId' | 'actionCaller' | 'actionRequestAttributionV1'>
  & Readonly<{ presentUserApproval?: Pick<NonNullable<ActionExecutorContext['presentUserApproval']>, 'decidingAccountId'> }>;

/** The Account an executing Action acts for: its admitted binding, else its runtime Account. */
export function readActionPrincipalAccountIdV1(context: Pick<ActionExecutorContext,
  'externalActionExecutionAuthorization' | 'runtimeAccountId'> | undefined): string | undefined {
  return context?.externalActionExecutionAuthorization?.binding.accountId ?? context?.runtimeAccountId ?? undefined;
}

/**
 * Work that names another person, such as their turn or a Workflow it started, and that the owner of the executing
 * Account didn't approve. Work that names nobody stays the owner's, unless its cause says another person set it off.
 */
export function isUnapprovedWorkForAnotherPersonV1(context: RequesterContext | undefined): boolean {
  const cause = context?.actionCaller?.kind === 'host' ? undefined : context?.actionRequestAttributionV1;
  const principalAccountId = readActionPrincipalAccountIdV1(context);
  if (!isFromAnotherPersonV1(cause, principalAccountId)) return false;
  return !principalAccountId || context?.presentUserApproval?.decidingAccountId !== principalAccountId;
}

/** Later messages decide anew; without this an Agent repeats the refusal to the owner too. */
const ASKED_ANEW_V1 = ' Each message is decided anew: when the Session owner asks, make the call again.';
const OTHER_PERSON_ACCOUNT_CAUSE_V1 = 'This reaches something that belongs to the Session owner\u2019s Account, such as their other Sessions, settings, sign-ins, lists from services they connected, sharing, Teams or Machines, so it runs only when the Session owner asks for it.';
const OTHER_PERSON_ACCOUNT_ERROR_V1 = `${OTHER_PERSON_ACCOUNT_CAUSE_V1} Ask the Session owner to send this request. An ordinary message in the Session is enough; their answer to a question you ask them is not, so say it in your reply instead of asking one.${ASKED_ANEW_V1}`;
const OTHER_PERSON_HOSTING_ACCOUNT_CAUSE_V1 = 'This signs in at a code hosting service, and Happier never uses the Session owner\u2019s hosting account for another person.';
const OTHER_PERSON_HOSTING_ACCOUNT_ERROR_V1 = `${OTHER_PERSON_HOSTING_ACCOUNT_CAUSE_V1} Reading changes, editing files and switching branches needs no account. Ask the Session owner to send this request as an ordinary message in the Session, or do it in a Session you started yourself, where your own hosting account is used.${ASKED_ANEW_V1}`;
const OTHER_PERSON_COMMIT_NAME_CAUSE_V1 = 'This writes a commit or stash, which carries a person\u2019s name, and Happier never uses the Session owner\u2019s name for another person. The changes stay in the files.';
const OTHER_PERSON_COMMIT_NAME_ERROR_V1 = `${OTHER_PERSON_COMMIT_NAME_CAUSE_V1} Ask the Session owner to send this request as an ordinary message in the Session, or do it in a Session you started yourself, where your own name is used.${ASKED_ANEW_V1}`;

const OTHER_PERSON_OWNER_APP_CAUSE_V1 = 'This acts in the Session owner\u2019s open Happier app, so it runs only for a message the Session owner sent.';
const OTHER_PERSON_OWNER_APP_ERROR_V1 = `${OTHER_PERSON_OWNER_APP_CAUSE_V1} Ask the Session owner to send this request. An ordinary message in the Session is enough.${ASKED_ANEW_V1}`;

/** Work that acts in the owner's open App runs only for the owner. */
export const OWNER_APP_REFUSAL_V1 = { ok: false as const, errorCode: 'client_not_available', error: OTHER_PERSON_OWNER_APP_ERROR_V1 };

/** Another person's work reaches nothing in the executing Account's open App. */
export function readOwnerAppRefusalV1(context: RequesterContext | undefined) {
  return isUnapprovedWorkForAnotherPersonV1(context) ? OWNER_APP_REFUSAL_V1 : null;
}

/** Another person's work never reaches what belongs to the executing Account outside this Session. Nobody is asked: only its owner can send this. */
export function readAccountChangeRefusalV1(context: RequesterContext | undefined) {
  return isUnapprovedWorkForAnotherPersonV1(context) ? {
    ok: false as const, errorCode: 'permission_denied',
    error: OTHER_PERSON_ACCOUNT_ERROR_V1,
  } : null;
}

/** The same person's own hosting account isn't here yet, and the executing Account's never signs in for them. */
export function readHostingAccountRefusalV1(context: RequesterContext | undefined) {
  return isUnapprovedWorkForAnotherPersonV1(context) ? {
    ok: false as const, errorCode: 'permission_denied',
    error: OTHER_PERSON_HOSTING_ACCOUNT_ERROR_V1,
  } : null;
}

const OTHER_PERSON_MACHINE_REACH_CAUSE_V1 = 'For everyone but the Session owner, Happier uses only the computer this Session runs on. Another computer, cloud computer or deployment here belongs to the Session owner.';
/** Why another person's turn reaches no computer beside the Session's own. An Ask made for them is theirs to decide, so the owner has nothing to approve. */
export const OTHER_PERSON_MACHINE_REACH_ERROR_V1 = `${OTHER_PERSON_MACHINE_REACH_CAUSE_V1} Ask them to send this request.${ASKED_ANEW_V1}`;

const OTHER_PERSON_CAUSES_V1 = new Map<unknown, string>([
  [OTHER_PERSON_ACCOUNT_ERROR_V1, OTHER_PERSON_ACCOUNT_CAUSE_V1],
  [OTHER_PERSON_HOSTING_ACCOUNT_ERROR_V1, OTHER_PERSON_HOSTING_ACCOUNT_CAUSE_V1],
  [OTHER_PERSON_COMMIT_NAME_ERROR_V1, OTHER_PERSON_COMMIT_NAME_CAUSE_V1],
  [OTHER_PERSON_MACHINE_REACH_ERROR_V1, OTHER_PERSON_MACHINE_REACH_CAUSE_V1],
  [OTHER_PERSON_OWNER_APP_ERROR_V1, OTHER_PERSON_OWNER_APP_CAUSE_V1],
]);

/** The refusal speaks to the Agent; this is what a view shows a person, usually the owner. Null: the failure is another one. */
export function readOtherPersonRefusalForViewV1(error: unknown): string | null {
  const cause = OTHER_PERSON_CAUSES_V1.get(error);
  return cause ? `${cause} The Session owner can start this themselves.` : null;
}

/** A commit for another person would carry the executing Account's name, unless theirs comes with the Action (`nameRequesterCommitV1`). */
export function readCommitNameRefusalV1(context: RequesterContext | undefined) {
  return isUnapprovedWorkForAnotherPersonV1(context) ? {
    ok: false as const, errorCode: 'permission_denied',
    error: OTHER_PERSON_COMMIT_NAME_ERROR_V1,
  } : null;
}

/** Whether the executing Account's own Workflow, not the person who ran it, chose the Saved Secrets this step sends. */
export function hasOwnWorkflowStepSecretsV1(context: Pick<ActionExecutorContext, 'admittedWorkflowStepSecrets'
  | 'externalActionExecutionAuthorization' | 'runtimeAccountId'> | undefined, actionId: string): boolean {
  const step = context?.admittedWorkflowStepSecrets;
  return step?.actionId === actionId && (step.savedByAccountId === null || step.savedByAccountId === readActionPrincipalAccountIdV1(context));
}

/** Copy at a custody boundary so later queued inputs cannot rewrite an earlier cause. */
export function materializeActionRequestAttributionV1(value: unknown): ActionRequestAttributionV1 {
  const result = ActionRequestAttributionV1Schema.parse(value);
  if (result.requester) Object.freeze(result.requester);
  Object.freeze(result.persona);
  if (result.origin) {
    Object.freeze(result.origin.kind === 'session' ? result.origin.session : result.origin.discussion);
    Object.freeze(result.origin);
  }
  return Object.freeze(result);
}

/** Only call with the authenticated transport receipt, never authored message metadata. */
export function deriveSessionInputActionRequestAttributionV1(params: Readonly<{
  requestRef: string | null;
  /** Absent on a legacy Home which cannot qualify a newly derived cause. */
  persona: ActionRequestAttributionV1['persona'] | null;
  messageRole: unknown;
  inputAdmissionReceipt: unknown;
  /** Only settled protected custody; authored top-level projection claims are ignored. */
  inputAuthority?: unknown;
  origin: ActionRequestAttributionV1['origin'];
}>): ActionRequestAttributionV1 | undefined {
  const receipt = SessionInputAdmissionReceiptV1Schema.safeParse(params.inputAdmissionReceipt);
  // A client may send a message without an id of its own; the stored message's id names it then.
  const requestRef = params.requestRef || params.origin?.messageId;
  if (!requestRef || !receipt.success) return undefined;
  // The Account an Embed's visitor sends through, or the computer that passes it on, is not who asked.
  const visitor = receipt.data.sentByEmbedVisitor;
  if (!visitor && receipt.data.issuer === 'authenticatedMachine' && params.messageRole === 'user') {
    const authority = SessionInputAuthoritySchema.safeParse(params.inputAuthority);
    if (authority.success && authority.data.actionRequestAttributionV1) {
      return materializeActionRequestAttributionV1(authority.data.actionRequestAttributionV1);
    }
  }
  if (!params.persona) return undefined;
  // The owner's computer delivers a followed update, but a follow someone else set is not the owner's request.
  const fromAnotherPerson = visitor || receipt.data.followSetByAnotherPerson;
  // Home's receipt says who sent it, whatever role its client gave the message.
  const accountId = fromAnotherPerson ? null
    : deriveSessionMessageAuthorAccountIdV1({ messageRole: 'user', inputAdmissionReceipt: params.inputAdmissionReceipt });
  return materializeActionRequestAttributionV1({
    requestRef,
    requester: accountId ? { serverId: params.persona.serverId, accountId } : null,
    ...(fromAnotherPerson ? { fromAnotherPerson: true } : {}),
    persona: params.persona,
    origin: params.origin,
  });
}
