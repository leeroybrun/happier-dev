import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import type { PendingMessage } from '@/sync/domains/state/storageTypes';
import { t } from '@/text';

import {
    createSessionInputFailureError,
    getPendingMessageVisualState,
    getPendingDeliveryBlockedReasonPresentation,
    canUseDirectPendingDeliveryActions,
    getSessionInputFailureLabelKey,
    offersPendingDeliverAndResume,
    pendingMessageStatesBlockedReason,
    readQueuedInputDeliverable,
    resolvePendingMessagesPresentation,
    resolveSessionDeliveryFailure,
    type PendingMessageVisualStateKind,
} from './pendingMessageVisualState';
import { INPUT_STOPPED_BEFORE_READ } from '@happier-dev/protocol/sessions/messages/pendingDeliveryBlockedReason';
import { buildSessionHostOnboardingInputV1 } from '@happier-dev/protocol/sessions';
import { buildTrustedHostSessionInputAdmissionV1, SESSION_INPUT_REQUEST_META_KEY, SESSION_MESSAGE_PROVENANCE_META_KEY } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { isHostAuthoredInputMeta } from '@/sync/domains/session/input/hostAuthoredInput';
import { writeSessionExplicitStopV1ToMetadata } from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';
import { createSessionAccessFixture } from '@/dev/testkit/fixtures/sessionFixtures';
import { presentExecutionRunFailureSummary } from '@/components/sessions/presentation/sessionRuntimeIssuePresentation';

function pendingMessage(overrides: Partial<PendingMessage> = {}): PendingMessage {
    return {
        id: 'p1',
        localId: 'p1',
        createdAt: 0,
        updatedAt: 0,
        source: 'server_pending',
        text: 'hello',
        rawRecord: {},
        ...overrides,
    };
}

describe('getPendingMessageVisualState', () => {
    it('warns that a new message can start another conversation after an uncertain initial delivery', () => {
        const blocked = pendingMessage({
            pendingDeliveryBlockedReason: 'delivery_outcome_uncertain',
            pendingDeliveryRuntimeIssue: {
                v: 1, scope: 'primary_session', status: 'failed', source: 'agent_session_error',
                occurredAt: 123, code: 'cloud_initial_receipt_unknown',
            },
        });
        const presentation = getPendingDeliveryBlockedReasonPresentation(blocked);
        expect(t(presentation.labelKey)).toContain('second conversation');
        expect(getPendingDeliveryBlockedReasonPresentation({
            ...blocked, pendingDeliveryRuntimeIssue: undefined,
        }).labelKey).toBe('session.pendingMessages.deliveryBlockedReasons.deliveryOutcomeUncertain');
    });

    it('says that a message stopped before the Agent read it was not sent, and keeps its send choices', async () => {
        const refused = pendingMessage({ pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'provider_rejected_before_acceptance' });
        const stopped = { ...refused, pendingDeliveryRuntimeIssue: {
            v: 1, scope: 'primary_session', status: 'failed', source: 'agent_session_error', occurredAt: 123, code: INPUT_STOPPED_BEFORE_READ,
        } } satisfies PendingMessage;
        expect(getPendingDeliveryBlockedReasonPresentation(stopped).message).toBe(t('session.runtimeFailure.inputStopped'));
        expect(canUseDirectPendingDeliveryActions(stopped)).toBe(canUseDirectPendingDeliveryActions(refused));
    });

    it('resolves a split queue once and reads only each visible record when deriving its row presentation', () => {
        let recordReads = 0;
        const messages = Array.from({ length: 24 }, (_, index) => {
            const message = pendingMessage({ id: `pending-${index}`, localId: `local-${index}`, pendingDeliveryStatus: index === 0 ? 'blocked' : 'server_queued' });
            Object.defineProperty(message, 'rawRecord', { get: () => { recordReads += 1; return {}; } });
            return message;
        });
        const queueContext = resolvePendingMessagesPresentation(messages);
        const initialReads = recordReads;
        for (const message of messages) {
            const row = resolvePendingMessagesPresentation(messages, {
                visibleMessageIds: new Set([message.id]), queueContext,
            });
            expect(row.shownRows.map((entry) => entry.message.id)).toEqual([message.id]);
        }
        // The projection's complete result is reused by row hosts and measurement; splitting it
        // must not repeat metadata parsing or queue grouping for every anchored retry row.
        expect(initialReads).toBeGreaterThan(0);
        expect(recordReads - initialReads).toBe(0);
    });
    it('leaves a failed start to the Session start-failure banner: no starting spinner and no second cause on the row', () => {
        const session = { activeAt: 0, active: false, pendingActivationAuthorization: undefined, pendingActivationFailureDetails: undefined,
            lastRuntimeIssue: { v: 1 as const, scope: 'primary_session' as const, status: 'failed' as const,
                code: 'agent_isolation_unavailable', source: 'dependency_failure' as const, occurredAt: 1 } };
        for (const pendingLaunch of [{ state: 'starting' as const },
            { state: 'failed' as const, message: 'Couldn’t start the session. (Error spawn_failed)', draftId: 'draft-1' }]) {
            const state = getPendingMessageVisualState(pendingMessage({ source: 'local_outbound', pendingLaunch }), { session });
            expect(state).toEqual({ kind: 'launch_failed', showSpinner: false, iconName: 'warning-circle' });
            expect(pendingMessageStatesBlockedReason(state)).toBe(false);
        }
    });
    it('lets a row blocked by the failed start read the banner\'s one cause instead of its own provider reason', () => {
        const session = { activeAt: 0, active: false, pendingActivationAuthorization: undefined, pendingActivationFailureDetails: undefined,
            lastRuntimeIssue: { v: 1 as const, scope: 'primary_session' as const, status: 'failed' as const,
                code: 'team_credential_binding_not_current', source: 'dependency_failure' as const, occurredAt: 1 } };
        const blocked = pendingMessage({ pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'provider_unavailable_before_acceptance' });
        const state = getPendingMessageVisualState(blocked, { session });
        expect(state.kind).toBe('blocked');
        // The banner says it once; the row's line says only "Blocked", and its own reader hears the banner's words.
        expect(pendingMessageStatesBlockedReason(state)).toBe(false);
        expect(state.deliveryBlockedPresentation?.message).toBe(t('session.startFailure.queuedInputCause.team_credential_binding_not_current'));
        // An Agent's own refusal of the start is that cause too, not "provider unavailable".
        const untrusted = getPendingMessageVisualState(blocked, { session: { ...session, lastRuntimeIssue: { ...session.lastRuntimeIssue,
            code: 'gemini_workspace_trust_required' } } });
        expect(pendingMessageStatesBlockedReason(untrusted)).toBe(false);
        expect(untrusted.deliveryBlockedPresentation?.message).toBe(t('session.startFailure.cause.gemini_workspace_trust_required'));
        // A person no longer entitled reads the access-removed cause from that same one notice.
        const removed = getPendingMessageVisualState(blocked, { session: { ...session, lastRuntimeIssue: { ...session.lastRuntimeIssue,
            code: 'session_team_credential_binding_rejected', failureCause: { phase: 'client_start' as const, failureReason: 'unknown' as const, providerErrorCode: 'access_removed' } } } });
        expect(pendingMessageStatesBlockedReason(removed)).toBe(false);
        expect(removed.deliveryBlockedPresentation?.message).toBe(t('session.startFailure.teamCredentialBinding.access_removed'));
        // A running Session, or one without that start failure, keeps the row's own reason.
        expect(pendingMessageStatesBlockedReason(getPendingMessageVisualState(blocked, { session: { ...session, active: true } }))).toBe(true);
    });
    it('paints a launch-owned first message as starting, then as a launch refusal with its typed reason', () => {
        const starting = pendingMessage({ source: 'local_outbound', pendingLaunch: { state: 'starting' } });
        expect(getPendingMessageVisualState(starting)).toEqual({ kind: 'starting', showSpinner: true, iconName: 'cloud-arrow-up' });
        const failed = pendingMessage({ source: 'local_outbound',
            pendingLaunch: { state: 'failed', message: 'The model is not available.', draftId: 'draft-1' } });
        const failedState = getPendingMessageVisualState(failed);
        expect(failedState).toMatchObject({ kind: 'launch_failed', showSpinner: false,
            deliveryBlockedPresentation: { labelKey: 'session.pendingMessages.deliveryStatus.notStarted', message: 'The model is not available.' } });
        expect(pendingMessageStatesBlockedReason(failedState)).toBe(true);
        // A terminal wait that ended without an outcome never keeps spinning as "starting".
        const unresolvedState = getPendingMessageVisualState(pendingMessage({ source: 'local_outbound', pendingLaunch: { state: 'unresolved' } }));
        // One voice: the row's status line says the outcome is unknown; no second notice repeats it.
        expect(unresolvedState).toEqual({ kind: 'launch_unresolved', showSpinner: false, iconName: 'warning-circle' });
        expect(pendingMessageStatesBlockedReason(unresolvedState)).toBe(false);
        // A launch-owned row is never the composer's direct send/steer target, whatever its delivery status.
        expect(canUseDirectPendingDeliveryActions({ ...starting, source: undefined })).toBe(false);
        expect(canUseDirectPendingDeliveryActions({ ...failed, source: undefined })).toBe(false);
    });
    it('keeps check-in holds and muted input distinct from unknown delivery failures', () => {
        expect(getPendingMessageVisualState(pendingMessage({
            pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'autonomous_check_in',
        }))).toMatchObject({ kind: 'blocked', showSpinner: false,
            deliveryBlockedPresentation: { labelKey: 'settingsCoordination.checkInPaused', isUnknown: false } });
        expect(getSessionInputFailureLabelKey(createSessionInputFailureError('session_input_muted')))
            .toBe('settingsCoordination.inputMuted');
    });
    it('treats server accepted rows as queued, not actively processing', () => {
        expect(getPendingMessageVisualState(pendingMessage({
            source: 'server_pending',
            deliveryStatus: 'accepted',
        }))).toEqual({
            kind: 'queued',
            showSpinner: false,
            iconName: 'clock',
            queuedRequestedAction: 'enqueue',
        });
    });

    it.each([
        ['enqueue', 'enqueue'],
        ['steer_if_active', 'steer_if_active'],
        ['steer_now', 'steer_now'],
        ['send_now', 'send_now'],
    ] as const)('keeps queued %s intent visible in the canonical visual state', (requestedAction, queuedRequestedAction) => {
        expect(getPendingMessageVisualState(pendingMessage({
            pendingRequestedAction: { v: 1, kind: requestedAction },
        }))).toMatchObject({
            kind: 'queued',
            queuedRequestedAction,
        });
    });

    it('surfaces malformed queued requested actions as an unsupported action reason', () => {
        expect(getPendingMessageVisualState(pendingMessage({
            pendingRequestedActionMalformed: true,
        }))).toMatchObject({
            kind: 'queued',
            queuedReason: 'unsupported_action',
        });
    });

    it.each([
        [{ runtimeReachable: false }, 'waiting_for_runtime'],
        [{ runtimeReachable: true, computerUnreachable: true }, 'waiting_for_runtime'],
        [{ runtimeReachable: true, hasEarlierRow: true, foregroundState: 'ready' }, 'waiting_for_predecessor'],
        [{ runtimeReachable: true, hasEarlierRow: true, hasBlockedEarlierRow: true, foregroundState: 'ready' }, 'waiting_for_blocked_predecessor'],
        [{ runtimeReachable: true, foregroundState: 'active_unsteerable' }, 'waiting_for_foreground_turn'],
        [{ runtimeReachable: true, foregroundState: 'ready', deliveryTiming: 'after_runtime_idle', runtimeActivity: 'active' }, 'waiting_for_runtime_activity'],
        [{ runtimeReachable: true, foregroundState: 'ready', deliveryTiming: 'after_runtime_idle', runtimeActivity: 'unknown' }, 'runtime_activity_unknown'],
    ] as const)('derives the canonical visible defer reason %s', (options, queuedReason) => {
        expect(getPendingMessageVisualState(pendingMessage({
            pendingRequestedAction: { v: 1, kind: 'enqueue' },
        }), options)).toMatchObject({ kind: 'queued', queuedReason });
    });

    it('says when a message that asked to join the turn falls back to waiting for it', () => {
        expect(getPendingMessageVisualState(pendingMessage({
            pendingRequestedAction: { v: 1, kind: 'steer_if_active' },
        }), { runtimeReachable: true, foregroundState: 'active_unsteerable' }))
            .toMatchObject({ kind: 'queued', queuedReason: 'steer_unavailable_waiting_for_turn' });
    });

    it('lets a head urgent exact action bypass automatic-timing defer reasons', () => {
        expect(getPendingMessageVisualState(pendingMessage({
            pendingRequestedAction: { v: 1, kind: 'send_now' },
        }), {
            runtimeReachable: true,
            foregroundState: 'active_unsteerable',
            deliveryTiming: 'after_runtime_idle',
            runtimeActivity: 'active',
        })).toMatchObject({ kind: 'queued', queuedRequestedAction: 'send_now' });
        expect(getPendingMessageVisualState(pendingMessage({
            pendingRequestedAction: { v: 1, kind: 'send_now' },
        }), {
            runtimeReachable: true,
            foregroundState: 'active_unsteerable',
            deliveryTiming: 'after_runtime_idle',
            runtimeActivity: 'active',
        })).not.toHaveProperty('queuedReason');
    });

    it('lets an urgent exact action outrank an earlier ordinary or blocked row', () => {
        expect(getPendingMessageVisualState(pendingMessage({
            pendingRequestedAction: { v: 1, kind: 'send_now' },
        }), {
            runtimeReachable: true,
            hasEarlierRow: true,
            foregroundState: 'active_unsteerable',
        })).toMatchObject({ kind: 'queued', queuedRequestedAction: 'send_now' });
        expect(getPendingMessageVisualState(pendingMessage({
            pendingRequestedAction: { v: 1, kind: 'send_now' },
        }), {
            runtimeReachable: true,
            hasEarlierRow: true,
            foregroundState: 'active_unsteerable',
        })).not.toHaveProperty('queuedReason');
    });

    it('keeps an urgent exact action serialized behind an earlier provider-custody claim', () => {
        expect(getPendingMessageVisualState(pendingMessage({
            pendingRequestedAction: { v: 1, kind: 'send_now' },
        }), {
            runtimeReachable: true,
            hasEarlierRow: true,
            hasProviderDeliveryInFlight: true,
            foregroundState: 'active_unsteerable',
        })).toMatchObject({
            kind: 'queued',
            queuedRequestedAction: 'send_now',
            queuedReason: 'waiting_for_predecessor',
        });
    });

    it('can send a steering-policy row during background work once provider custody clears', () => {
        const row = pendingMessage({ pendingRequestedAction: { v: 1, kind: 'steer_if_active' } });
        const activity = {
            hasEarlierRow: true,
            foregroundState: 'ready',
            deliveryTiming: 'after_runtime_idle',
            runtimeActivity: 'active',
        } as const;
        expect(getPendingMessageVisualState(row, activity)).not.toHaveProperty('queuedReason');
        expect(getPendingMessageVisualState(row, { ...activity, hasProviderDeliveryInFlight: true }))
            .toMatchObject({ queuedReason: 'waiting_for_predecessor' });
    });

    it('shows saving only for local outbound rows that are not yet accepted', () => {
        expect(getPendingMessageVisualState(pendingMessage({
            source: 'local_outbound',
            deliveryStatus: 'queued',
        }))).toEqual({
            kind: 'saving',
            showSpinner: true,
            iconName: 'cloud-arrow-up',
        });
    });

    it('surfaces unconfirmed and exhausted sends as distinct durable states', () => {
        expect(getPendingMessageVisualState(pendingMessage({
            source: 'local_outbound',
            deliveryStatus: 'queued',
            sendState: 'unconfirmed',
        }))).toMatchObject({ kind: 'send_unconfirmed', showSpinner: true });
        expect(getPendingMessageVisualState(pendingMessage({
            source: 'local_outbound',
            deliveryStatus: 'queued',
            sendState: 'failed',
        }))).toMatchObject({ kind: 'send_failed', showSpinner: false });
    });

    it('lets durable server Pending truth outrank a stale local send failure', () => {
        expect(getPendingMessageVisualState(pendingMessage({
            source: 'server_pending',
            deliveryStatus: 'queued',
            sendState: 'failed',
        }))).toMatchObject({ kind: 'queued' });
    });

    it('keeps cancellation distinct from send retry state', () => {
        expect(getPendingMessageVisualState(pendingMessage({
            source: 'local_outbound',
            deliveryStatus: 'queued',
            pendingOutboxOperation: 'cancel',
        }))).toMatchObject({ kind: 'cancelling', showSpinner: true });
        expect(getPendingMessageVisualState(pendingMessage({
            source: 'local_outbound',
            deliveryStatus: 'queued',
            pendingOutboxOperation: 'cancel',
            sendState: 'failed',
        }))).toMatchObject({ kind: 'cancel_failed', showSpinner: false });
    });

    it('allows the caller to mark the single row currently materializing', () => {
        expect(getPendingMessageVisualState(pendingMessage({ id: 'p2', localId: 'p2' }), {
            materializingLocalIds: new Set(['p2']),
        })).toEqual({
            kind: 'materializing',
            showSpinner: true,
            iconName: 'navigation-arrow',
        });
    });

    it('leaves a message blocked while the person is asked whether to send it again', () => {
        const uncertain = pendingMessage({ id: 'p2', localId: 'p2', source: 'server_pending',
            pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'delivery_outcome_uncertain' });
        expect(getPendingMessageVisualState(uncertain, { materializingLocalIds: new Set(['p2']) }))
            .toEqual(getPendingMessageVisualState(uncertain));
    });

    it('treats server-delivering rows as delivery-owned work', () => {
        expect(getPendingMessageVisualState(pendingMessage({
            pendingDeliveryStatus: 'server_delivering',
        }))).toEqual({
            kind: 'delivering',
            showSpinner: true,
            iconName: 'navigation-arrow',
            deliveryMutationPolicy: 'effect_possible',
        });
    });

    it('reads a taken but unconfirmed message as queued while its computer is unreachable, still not to be changed', () => {
        expect(getPendingMessageVisualState(pendingMessage({
            pendingDeliveryStatus: 'server_delivering',
        }), { runtimeReachable: true, computerUnreachable: true })).toEqual({
            kind: 'queued',
            showSpinner: false,
            iconName: 'clock',
            queuedReason: 'waiting_for_runtime',
            deliveryMutationPolicy: 'effect_possible',
        });
    });

    it('keeps retained external handoffs visible without implying active provider delivery', () => {
        expect(getPendingMessageVisualState(pendingMessage({
            pendingDeliveryStatus: 'external_handoff',
        }))).toEqual({
            kind: 'delivering',
            showSpinner: false,
            iconName: 'navigation-arrow',
            deliveryMutationPolicy: 'effect_possible',
        });
    });

    it('attaches reason-specific presentation for blocked rows', () => {
        expect(getPendingMessageVisualState(pendingMessage({
            pendingDeliveryStatus: 'blocked',
            pendingDeliveryBlockedReason: 'provider_unavailable_before_acceptance',
        }))).toEqual({
            kind: 'blocked',
            showSpinner: false,
            iconName: 'warning-circle',
            deliveryBlockedPresentation: {
                labelKey: 'session.pendingMessages.deliveryBlockedReasons.providerUnavailableBeforeAcceptance',
                isUnknown: false,
            },
        });

        expect(getPendingMessageVisualState(pendingMessage({
            pendingDeliveryStatus: 'blocked',
            pendingDeliveryBlockedReason: 'session_input_target_unavailable',
        }))).toEqual({
            kind: 'blocked',
            showSpinner: false,
            iconName: 'warning-circle',
            deliveryBlockedPresentation: {
                labelKey: 'session.pendingMessages.deliveryBlockedReasons.targetUnavailable',
                isUnknown: false,
            },
        });

        // Queued by 0.2 for another person: both the author and the Session's owner read what they can do.
        expect(getPendingMessageVisualState(pendingMessage({
            pendingDeliveryStatus: 'blocked',
            pendingDeliveryBlockedReason: 'author_must_resend',
        })).deliveryBlockedPresentation).toEqual({
            labelKey: 'session.pendingMessages.deliveryBlockedReasons.authorMustResend',
            isUnknown: false,
        });

        expect(getPendingMessageVisualState(pendingMessage({
            pendingDeliveryStatus: 'blocked',
            pendingDeliveryBlockedReason: 'conditional_steer_unavailable',
        }))).toEqual({
            kind: 'blocked',
            showSpinner: false,
            iconName: 'warning-circle',
            deliveryBlockedPresentation: {
                labelKey: 'session.pendingMessages.deliveryBlockedReasons.unknown',
                isUnknown: false,
            },
        });
    });

    it('says why a refused "Steer now" was not sent', () => {
        const { deliveryBlockedPresentation } = getPendingMessageVisualState(pendingMessage({
            pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'steering_unavailable',
        }));
        expect(deliveryBlockedPresentation).toEqual({ isUnknown: false,
            labelKey: 'session.pendingMessages.deliveryBlockedReasons.steeringUnavailable' });
    });

    it('says beside a waiting message that a limit ended the Run it was for', () => {
        const issue = { v: 1, scope: 'primary_session', status: 'failed', occurredAt: 1, source: 'usage_limit', code: 'usage_limit',
            usageLimit: { v: 1, resetAtMs: Date.UTC(2100, 0, 1), retryAfterMs: null, quotaScope: 'account', recoverability: 'wait' } } satisfies PendingMessage['pendingDeliveryRuntimeIssue'];
        const message = getPendingMessageVisualState(pendingMessage({ pendingDeliveryStatus: 'blocked',
            pendingDeliveryBlockedReason: 'session_input_target_unavailable', pendingDeliveryRuntimeIssue: issue })).deliveryBlockedPresentation?.message;
        const onTheRun = presentExecutionRunFailureSummary({ code: 'usage_limit', runtimeIssueV1: issue });
        expect(onTheRun).toEqual({ summary: expect.any(String), reset: expect.any(String) });
        expect(message).toContain(onTheRun.summary);
        expect(message).toContain(onTheRun.reset);
    });

    it('shows the provider authentication refusal on the exact blocked input', () => {
        const state = getPendingMessageVisualState(pendingMessage({
            pendingDeliveryStatus: 'blocked',
            pendingDeliveryBlockedReason: 'provider_rejected_before_acceptance',
            pendingDeliveryRuntimeIssue: {
                v: 1, scope: 'primary_session', status: 'failed', occurredAt: 1,
                source: 'agent_session_error', code: 'credential_unavailable',
            },
        }));
        expect(state.deliveryBlockedPresentation?.message).toBe(t('session.startFailure.cause.credential_unavailable'));
        expect(state.deliveryMutationPolicy).toBeUndefined();
    });

    it('shows the stored daemon authority failure after the Session recovers', () => {
        const state = getPendingMessageVisualState(pendingMessage({
            pendingDeliveryStatus: 'blocked',
            pendingDeliveryBlockedReason: 'provider_unavailable_before_acceptance',
            pendingDeliveryRuntimeIssue: {
                v: 1, scope: 'primary_session', status: 'failed', occurredAt: 1,
                source: 'agent_session_error', code: 'native_agent_privileged_effect_authority_unavailable',
            },
        }), { session: { active: true, activeAt: 2 } });
        expect(state.deliveryBlockedPresentation?.message)
            .toBe(t('session.startFailure.cause.native_agent_privileged_effect_authority_unavailable'));
    });

    it('shows the sign-in refusal on the message whose native launch needed it', () => {
        const state = getPendingMessageVisualState(pendingMessage({
            pendingDeliveryStatus: 'blocked',
            pendingDeliveryBlockedReason: 'provider_unavailable_before_acceptance',
            pendingDeliveryRuntimeIssue: {
                v: 1, scope: 'primary_session', status: 'failed', occurredAt: 1,
                source: 'agent_session_error', code: 'plugin_managed_service_establishment_failed',
                failureCause: {
                    phase: 'client_start', failureReason: 'unknown',
                    actionCause: {
                        phase: 'managed_service.establishment', errorClass: 'PluginError',
                        errorCode: 'project_requester_credentials_unavailable', httpStatus: null,
                    },
                },
            },
        }), { session: { active: true, activeAt: 2 } });

        expect(state.deliveryBlockedPresentation?.message)
            .toBe(t('terminalEmbedded.errors.projectRequesterCredentialsUnavailable'));
    });

    it.each([
        'ambiguous_terminal_delivery',
        'delivery_outcome_uncertain',
        'team_access_removed',
        'unknown',
    ] as const)('fails closed for effect-possible blocked reason %s', (pendingDeliveryBlockedReason) => {
        expect(getPendingMessageVisualState(pendingMessage({
            pendingDeliveryStatus: 'blocked',
            pendingDeliveryBlockedReason,
        }))).toMatchObject({
            kind: 'blocked',
            deliveryMutationPolicy: 'effect_possible',
        });
    });

    it('presents runtime-config and capture-style blockers as known blocked states', () => {
        expect(getPendingMessageVisualState(pendingMessage({
            pendingDeliveryStatus: 'blocked',
            pendingDeliveryBlockedReason: 'runtime_config_blocked',
        }))).toMatchObject({
            kind: 'blocked',
            deliveryBlockedPresentation: {
                labelKey: 'session.pendingMessages.deliveryBlockedReasons.runtimeConfigBlocked',
                isUnknown: false,
            },
        });

        expect(getPendingMessageVisualState(pendingMessage({
            pendingDeliveryStatus: 'blocked',
            pendingDeliveryBlockedReason: 'capture_style_unavailable',
        }))).toMatchObject({
            kind: 'blocked',
            deliveryBlockedPresentation: {
                labelKey: 'session.pendingMessages.deliveryBlockedReasons.captureStyleUnavailable',
                isUnknown: false,
            },
        });
    });

    it('gives an untyped runtime-config block one Session-level message without inventing account recovery', () => {
        const blocked = pendingMessage({ pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'runtime_config_blocked' });
        // The row defers: its reason belongs to the Session's account, said once with its next action.
        expect(getPendingMessageVisualState(blocked).deliveryBlockedPresentation?.recovery).toBe('choose_account');
        expect(pendingMessageStatesBlockedReason(getPendingMessageVisualState(blocked))).toBe(false);
        const failure = resolveSessionDeliveryFailure([pendingMessage({ id: 'q', localId: 'q' }), blocked], null, false);
        expect(failure?.recovery).toBeNull();
        expect(failure?.message).toBe(t('session.pendingMessages.deliveryBlockedReasons.runtimeConfigBlocked'));
        // Removed machine access has no account to choose; other blockers stay on their row.
        expect(resolveSessionDeliveryFailure([blocked], null, true)).toBeNull();
        expect(resolveSessionDeliveryFailure([{ ...blocked, pendingDeliveryBlockedReason: 'payload_too_large' }], null, false)).toBeNull();
        expect(resolveSessionDeliveryFailure([pendingMessage()], null, false)).toBeNull();
    });

    it('leaves a gone conversation to the start-failure notice, and keeps any other refusal on its message', () => {
        const refused = (code: string) => pendingMessage({ pendingDeliveryStatus: 'blocked',
            pendingDeliveryBlockedReason: 'provider_rejected_before_acceptance', pendingDeliveryRuntimeIssue: {
                v: 1, scope: 'primary_session', status: 'failed', source: 'agent_session_error', occurredAt: 1, code } });
        const session = { active: true, activeAt: 1 };
        const gone = getPendingMessageVisualState(refused('AGENT_RESUME_PROVIDER_STATE_MISSING'), { session });
        expect(gone.deliveryBlockedPresentation?.statedByStartFailure).toBe(true);
        expect(pendingMessageStatesBlockedReason(gone)).toBe(false);
        const other = getPendingMessageVisualState(refused('provider_refused'), { session });
        expect(pendingMessageStatesBlockedReason(other)).toBe(true);
        // The same cause for a message no start took: the notice says it, whichever way the Home ended its wait.
        const neverTaken = pendingMessage({ pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'session_input_target_unavailable' });
        const stopped = (code: string) => ({ active: false, activeAt: 1, lastRuntimeIssue: {
            v: 1 as const, scope: 'primary_session' as const, status: 'failed' as const, source: 'agent_session_error' as const, occurredAt: 1, code } });
        expect(getPendingMessageVisualState(neverTaken, { session: stopped('AGENT_RESUME_PROVIDER_STATE_MISSING') })
            .deliveryBlockedPresentation?.statedByStartFailure).toBe(true);
        expect(pendingMessageStatesBlockedReason(getPendingMessageVisualState(neverTaken, { session: stopped('provider_refused') }))).toBe(true);
        // Also when this message's own start was refused: one notice, not a second one beside it.
        expect(resolveSessionDeliveryFailure([neverTaken], { ...stopped('AGENT_RESUME_PROVIDER_STATE_MISSING'),
            pendingActivationAuthorization: { requestId: neverTaken.localId!, requestedAt: 2, status: 'failed', failureCode: 'runtime_start_failed' },
            pendingActivationFailureDetails: { reason: 'identity-unavailable' } }, false)).toBeNull();
        // A refused permission mode reads on the message itself, and the one after it says what it waits for.
        const presentation = resolvePendingMessagesPresentation([
            refused('agent_tool_list_unsupported'), pendingMessage({ id: 'later', localId: 'later' })], { session });
        expect(presentation.rows[0]).toMatchObject({ statesBlockedReason: true, visualState: { deliveryBlockedPresentation: {
            message: t('session.startFailure.cause.agent_tool_list_unsupported') } } });
        expect(presentation.rows[1]!.hasBlockedEarlierRow).toBe(true);
    });

    it('stops telling to resume a Session that runs again, for a message its earlier start never took', () => {
        const blocked = pendingMessage({ pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'session_input_target_unavailable' });
        const said = (message: PendingMessage, active: boolean) =>
            getPendingMessageVisualState(message, { session: { active, activeAt: 1 } }).deliveryBlockedPresentation?.labelKey;
        expect(said(blocked, false)).toBe('session.pendingMessages.deliveryBlockedReasons.targetUnavailable');
        expect(said(blocked, true)).toBe('session.pendingMessages.discarded.failedTitle');
        // A message for a Run waits for that Run, not for the Session.
        expect(said({ ...blocked, recipient: { kind: 'execution_run', runId: 'run-1' } }, true))
            .toBe('session.pendingMessages.deliveryBlockedReasons.targetUnavailable');
    });

    it('says that the computer keeps no start of this Session, and offers a new Session', () => {
        const blocked = pendingMessage({ pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'session_input_target_unavailable' });
        const session = { active: false, activeAt: 1, pendingActivationFailureDetails: { reason: 'identity-unavailable' as const },
            pendingActivationAuthorization: { status: 'failed' as const, failureCode: 'runtime_start_failed' as const,
                requestId: blocked.localId ?? blocked.id, requestedAt: 2 } };
        const said = { message: t('session.pendingMessages.deliveryBlockedReasons.startNotPossible'), recovery: 'new_session' };
        expect(resolveSessionDeliveryFailure([blocked], session, false)).toEqual(said);
        expect(getPendingMessageVisualState(blocked, { session }).deliveryBlockedPresentation).toMatchObject(said);
        // Another message's refusal, or one with its own cause, keeps the words it had.
        for (const other of [
            { ...session, pendingActivationAuthorization: { ...session.pendingActivationAuthorization, requestId: 'earlier' } },
            { ...session, pendingActivationFailureDetails: { reason: 'identity-unavailable' as const, runtimeReason: 'encryption_material_unavailable' as const } },
        ]) expect(getPendingMessageVisualState(blocked, { session: other }).deliveryBlockedPresentation?.recovery).toBeUndefined();
        expect(getPendingMessageVisualState(blocked, { session, machineAccessRemoved: true }).deliveryBlockedPresentation)
            .toMatchObject({ message: t('session.accessWithdrawn') });
    });

    it('presents removed machine access for a runtime-config block and retracts it when access returns', () => {
        const message = pendingMessage({
            pendingDeliveryStatus: 'blocked',
            pendingDeliveryBlockedReason: 'runtime_config_blocked',
        });
        expect(getPendingMessageVisualState(message, { machineAccessRemoved: true })).toMatchObject({
            kind: 'blocked',
            deliveryBlockedPresentation: {
                message: t('session.accessWithdrawn'),
                isUnknown: false,
                // DESIGN-ACCEPT-152 fix 29 (#44): one cause, one word: the withdrawal holds it, as a held row says.
                heldByWithdrawal: true,
            },
        });
        expect(getPendingMessageVisualState(message, { machineAccessRemoved: false }).deliveryBlockedPresentation)
            .not.toHaveProperty('message');
        expect(getPendingMessageVisualState(message, { machineAccessRemoved: false }).deliveryBlockedPresentation)
            .not.toHaveProperty('heldByWithdrawal');
        expect(getPendingMessageVisualState({ ...message, pendingDeliveryBlockedReason: 'terminal_composer_draft' }, {
            machineAccessRemoved: true,
        }).deliveryBlockedPresentation).toEqual({
            labelKey: 'session.pendingMessages.deliveryBlockedReasons.terminalComposerDraft',
            isUnknown: false,
        });
    });

    it('marks unknown raw delivery states as unknown blocked presentation', () => {
        expect(getPendingMessageVisualState(pendingMessage({
            pendingDeliveryStatus: 'blocked',
            pendingDeliveryBlockedReason: 'unknown',
            pendingDeliveryBlockedReasonRaw: 'newer_runtime_reason',
        }))).toEqual({
            kind: 'blocked',
            showSpinner: false,
            iconName: 'warning-circle',
            deliveryBlockedPresentation: {
                labelKey: 'session.pendingMessages.deliveryBlockedReasons.unknown',
                isUnknown: true,
            },
            deliveryMutationPolicy: 'effect_possible',
        });
    });

    it('keeps transcript components from branching on raw pending delivery status fields', () => {
        const source = readFileSync(resolve(__dirname, 'PendingMessagesTranscriptBlock.tsx'), 'utf8');

        expect(source).not.toContain('getPendingDeliveryBlockedReasonPresentation');
        expect(source).not.toMatch(/message\.pendingDeliveryStatus(?:Raw)?/);
        expect(source).not.toMatch(/pendingDeliveryStatus\s*===/);
    });
});

/**
 * Which rows state their own blocked reason (CALM-1110: one line of meta on the row's status line).
 * `blocked` and a launch that did not start do; a Session-owned block is said once by the Session, never on the row.
 */
describe('pendingMessageStatesBlockedReason', () => {
    const EXPECTED_BY_KIND = {
        held: true,
        saving: false,
        send_unconfirmed: false,
        send_failed: false,
        cancelling: false,
        cancel_failed: false,
        queued: false,
        delivering: false,
        materializing: false,
        blocked: true,
        starting: false,
        launch_unresolved: false,
        // Without a Session start-failure notice the row itself says the launch did not start.
        launch_failed: true,
    } as const satisfies Record<PendingMessageVisualStateKind, boolean>;

    const REACHED_BY: Readonly<Record<PendingMessageVisualStateKind, () => PendingMessage>> = {
        held: () => pendingMessage(),
        saving: () => pendingMessage({ source: 'local_outbound' }),
        send_unconfirmed: () => pendingMessage({ source: 'local_outbound', sendState: 'unconfirmed' }),
        send_failed: () => pendingMessage({ source: 'local_outbound', sendState: 'failed' }),
        cancelling: () => pendingMessage({ source: 'local_outbound', pendingOutboxOperation: 'cancel' }),
        cancel_failed: () => pendingMessage({ source: 'local_outbound', pendingOutboxOperation: 'cancel', sendState: 'failed' }),
        queued: () => pendingMessage({ pendingDeliveryStatus: 'server_queued' }),
        delivering: () => pendingMessage({ pendingDeliveryStatus: 'server_delivering' }),
        materializing: () => pendingMessage({ pendingDeliveryStatus: 'server_queued' }),
        blocked: () => pendingMessage({
            pendingDeliveryStatus: 'blocked',
            pendingDeliveryBlockedReason: 'terminal_composer_draft',
        }),
        starting: () => pendingMessage({ source: 'local_outbound', pendingLaunch: { state: 'starting' } }),
        launch_unresolved: () => pendingMessage({ source: 'local_outbound', pendingLaunch: { state: 'unresolved' } }),
        launch_failed: () => pendingMessage({ source: 'local_outbound',
            pendingLaunch: { state: 'failed', message: 'The model is not available.', draftId: 'draft-1' } }),
    };

    it('classifies every visual state a pending row can reach', () => {
        for (const [kind, expected] of Object.entries(EXPECTED_BY_KIND)) {
            const typedKind = kind as PendingMessageVisualStateKind;
            const visualState = getPendingMessageVisualState(
                REACHED_BY[typedKind](),
                typedKind === 'materializing' ? { materializingLocalIds: new Set(['p1']) }
                    : typedKind === 'held' ? { machineAccessRemoved: true } : undefined,
            );
            expect(visualState.kind, `fixture for ${kind} drifted`).toBe(typedKind);
            expect(pendingMessageStatesBlockedReason(visualState), kind).toBe(expected);
        }
    });

    it('reads the blocked reason off the presentation the block itself renders', () => {
        // The block states a reason iff `deliveryBlockedPresentation` exists, so a new kind that starts
        // carrying one states it too.
        expect(pendingMessageStatesBlockedReason({
            kind: 'queued',
            showSpinner: false,
            iconName: 'clock',
            deliveryBlockedPresentation: { labelKey: 'session.pendingMessages.deliveryBlockedReasons.unknown', isUnknown: true },
        })).toBe(true);
    });
});

describe('session input failure copy owner', () => {
    it('points a missing admitted runner runtime source to the existing runner restart guidance', () => {
        expect(getSessionInputFailureLabelKey(Object.assign(new Error('private runtime detail'), {
            code: 'RUNNER_AGENT_SESSION_RUNTIME_SOURCE_MISSING',
        }))).toBe('session.staleRunner.banner.body');
    });

    it('gives delivery_outcome_uncertain its own copy instead of the generic needs-review label', () => {
        expect(getPendingMessageVisualState(pendingMessage({
            pendingDeliveryStatus: 'blocked',
            pendingDeliveryBlockedReason: 'delivery_outcome_uncertain',
        })).deliveryBlockedPresentation).toEqual({
            labelKey: 'session.pendingMessages.deliveryBlockedReasons.deliveryOutcomeUncertain',
            isUnknown: false,
        });
    });

    it('resolves a coded admission or Run-launch failure to a translation key and never to the raw code', () => {
        expect(getSessionInputFailureLabelKey(
            Object.assign(new Error('session_input_target_unavailable'), { code: 'session_input_target_unavailable' }),
        )).toBe('session.pendingMessages.admissionRejected.targetUnavailable');
        expect(getSessionInputFailureLabelKey(
            Object.assign(new Error('session_input_target_update_required'), { code: 'session_input_target_update_required' }),
        )).toBe('session.pendingMessages.admissionRejected.targetUpdateRequired');
        expect(getSessionInputFailureLabelKey(createSessionInputFailureError('session_team_credential_binding_rejected')))
            .toBe('session.startFailure.cause.teamCredential');
        expect(getSessionInputFailureLabelKey(createSessionInputFailureError('model_not_granted')))
            .toBe('session.pendingMessages.admissionRejected.modelNotGranted');
        expect(getSessionInputFailureLabelKey(createSessionInputFailureError('permission_mode_not_granted')))
            .toBe('session.pendingMessages.admissionRejected.permissionModeNotGranted');
        expect(getSessionInputFailureLabelKey(createSessionInputFailureError('execution_run_target_changed')))
            .toBe('sessionDrafts.executionRunStart.targetChanged');
        const resetKey = getSessionInputFailureLabelKey(createSessionInputFailureError('team_credential_binding_not_current'));
        expect(resetKey).toBe('session.startFailure.cause.team_credential_binding_not_current');
        expect(t(resetKey!)).not.toBe(resetKey);
        expect(getSessionInputFailureLabelKey(new Error('participant send rejected'))).toBeNull();
        expect(getSessionInputFailureLabelKey(Object.assign(new Error('x'), { code: 'not_a_known_code' }))).toBeNull();
    });
});

describe('pending delivery actions', () => {
    it('allows the queued row and retains custody restrictions', () => {
        expect(canUseDirectPendingDeliveryActions(pendingMessage())).toBe(true);
        expect(canUseDirectPendingDeliveryActions(pendingMessage({ pendingDecryption: { kind: 'loading' } }))).toBe(false);
        expect(canUseDirectPendingDeliveryActions(pendingMessage({ source: 'local_outbound', deliveryStatus: 'queued' }))).toBe(false);
        expect(canUseDirectPendingDeliveryActions(pendingMessage({ pendingOutboxOperation: 'cancel' }))).toBe(false);
        expect(canUseDirectPendingDeliveryActions(pendingMessage({ pendingOutboxOperation: 'enqueue' }))).toBe(false);
        expect(canUseDirectPendingDeliveryActions(pendingMessage({ pendingDecryptFailure: { kind: 'decrypt_failed' } }))).toBe(false);
        expect(canUseDirectPendingDeliveryActions(pendingMessage({ pendingDeliveryStatus: 'server_delivering' }))).toBe(false);
    });

    it('offers no Send now on a closed Session this person cannot start, only the message the owner’s start delivers', () => {
        const queued = pendingMessage({ pendingDeliveryStatus: 'server_queued' });
        const session = { active: false, metadata: null };
        const guest = { ...session, access: createSessionAccessFixture('edit') };
        expect(canUseDirectPendingDeliveryActions(queued, undefined, guest)).toBe(false);
        expect(canUseDirectPendingDeliveryActions(queued, undefined, { ...guest, active: true })).toBe(true);
        expect(canUseDirectPendingDeliveryActions(queued, undefined, { ...guest, runtimePlacement: { kind: 'home' } })).toBe(true);
        expect(canUseDirectPendingDeliveryActions(queued, undefined, { ...session, access: createSessionAccessFixture('owner') })).toBe(true);
    });

    it('waits for the queue before the start-failure step is chosen, so a cold load never flips its words', () => {
        expect(readQueuedInputDeliverable([pendingMessage()], undefined, false)).toBeNull();
        expect(readQueuedInputDeliverable([pendingMessage({ pendingDecryption: { kind: 'loading' } })], undefined, true)).toBeNull();
        expect(readQueuedInputDeliverable([pendingMessage()], undefined, true)).toBe(true);
        expect(readQueuedInputDeliverable([pendingMessage({ source: 'local_outbound', deliveryStatus: 'queued' })], undefined, true)).toBe(false);
        expect(readQueuedInputDeliverable([], undefined, true)).toBe(false);
    });
});

describe('a new Bot\'s first-run seed while it is pending', () => {
    // The real birth record (`preparedSessionBirth`): template facts plus host provenance and request, no Home authority yet.
    const onboarding = buildSessionHostOnboardingInputV1({ templateName: 'Coffee Companion', templateVersion: '1.0.10', authorDisplayName: 'Mara' });
    const seed = (overrides: Partial<PendingMessage> = {}) => pendingMessage({
        text: onboarding.initialInput.text,
        rawRecord: { meta: { ...onboarding.meta, [SESSION_MESSAGE_PROVENANCE_META_KEY]: onboarding.inputAdmission.provenance,
            [SESSION_INPUT_REQUEST_META_KEY]: onboarding.inputAdmission.request } },
        ...overrides,
    });

    it('is the host\'s quiet line, not the person\'s bubble, and never paints its own blocked notice', () => {
        const [row] = resolvePendingMessagesPresentation([seed({
            pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'runtime_config_blocked' })]).rows;
        expect(row).toMatchObject({ isHostInput: true, hostOnboarding: true, statesBlockedReason: false });
    });

    it('reads a decided approval\'s queued result as the host\'s quiet line, not the person\'s bubble', () => {
        // DESIGN-ACCEPT-152 #5/#43: "Failed · Open a page in the Browser" was drawn as the person's own queued message.
        // The queued record carries host provenance but no Home authority yet, so the host-authored predicate alone says no.
        const meta = { [SESSION_MESSAGE_PROVENANCE_META_KEY]: buildTrustedHostSessionInputAdmissionV1('mcp').provenance };
        expect(isHostAuthoredInputMeta(meta)).toBe(false);
        const [row] = resolvePendingMessagesPresentation([pendingMessage({
            localId: 'approval-result:artifact-1',
            text: JSON.stringify({ actionId: 'browser.open', status: 'executed', execution: { executedAtMs: 1, ok: false, errorCode: 'browser_unavailable' } }),
            rawRecord: { meta },
        })]).rows;
        expect(row).toMatchObject({ isHostInput: true, hostOnboarding: false });
        // A person's words under the same local id prefix stay theirs.
        const [own] = resolvePendingMessagesPresentation([pendingMessage({ localId: 'approval-result:artifact-1' })]).rows;
        expect(own).toMatchObject({ isHostInput: false });
    });

    it('reads the continuation Happier sends after a limit as its own quiet line, and the same words typed by a person as theirs', () => {
        const text = 'Continue where you left off';
        const [sent] = resolvePendingMessagesPresentation([pendingMessage({ localId: 'connected-service-continuation:0123', text })]).rows;
        const [typed] = resolvePendingMessagesPresentation([pendingMessage({ text })]).rows;
        expect([sent?.isHostInput, typed?.isHostInput]).toEqual([true, false]);
    });

    it('reads a waiting change of manager as Happier\u2019s own quiet line', () => {
        const [row] = resolvePendingMessagesPresentation([pendingMessage({
            localId: 'manager-notice:child:relation-2:detached', text: 'You were detached from your manager.' })]).rows;
        expect(row?.isHostInput).toBe(true);
    });

    it('leaves an ordinary message the person typed as their own', () => {
        const [row] = resolvePendingMessagesPresentation([pendingMessage({
            pendingDeliveryStatus: 'blocked', pendingDeliveryBlockedReason: 'runtime_config_blocked' })]).rows;
        // Still the person's own message; its account block is said once by the Session line (JOURNEY-UX-1107 B).
        expect(row).toMatchObject({ isHostInput: false, hostOnboarding: false, statesBlockedReason: false });
    });
});

describe('offersPendingDeliverAndResume', () => {
    // DESIGN-ACCEPT-152 fix 1 / PF1: while a held message can be delivered by Resume, that row's
    // "Deliver and resume" is the one next step; the start-failure banner's Retry runs the same Resume without it.
    const stopped = (access = createSessionAccessFixture('owner')) => ({ active: false, access,
        metadata: writeSessionExplicitStopV1ToMetadata({ path: '/repo' },
            { v: 1, cause: 'explicit_stop', requestId: 'person-stop', requestedAtMs: 1 }) }) as never;
    const held = pendingMessage({ id: 'held', localId: 'held-original', pendingDeliveryStatus: 'server_queued' });

    it('is true for a queued original on a person-stopped Session the viewer can send to', () => {
        expect(offersPendingDeliverAndResume([held], stopped())).toBe(true);
    });

    it('is false without a held message, without send access, or while the Session runs', () => {
        expect(offersPendingDeliverAndResume([], stopped())).toBe(false);
        expect(offersPendingDeliverAndResume([held], stopped(createSessionAccessFixture('view')))).toBe(false);
        expect(offersPendingDeliverAndResume([held], { ...(stopped() as object), active: true } as never)).toBe(false);
        expect(offersPendingDeliverAndResume([held], null)).toBe(false);
    });
});
