import { lazyZodSchema } from '../../lazyZodSchema.js';
import { z } from '../../zodRuntimePolicy.js';

export const BrowserAutomationErrorCodeV1Schema = lazyZodSchema(() => z.enum([
  /**
   * A mutating automation action is already in flight for this view. This is the single-flight
   * denial and the only concurrency arbitration in the corridor; it replaced the `lease_*` codes
   * of the removed action-lease system, which no code path could ever mint.
   */
  'automation_busy',
  'blocked_by_policy',
  'cross_origin_frame_unavailable',
  'human_interrupted',
  'navigation_mismatch',
  'not_implemented',
  'owner_conflict',
  'owner_disconnected',
  'owner_mismatch',
  'page_thread_blocked',
  'policy_denied',
  'reviewed_form_changed',
  'runtime_unavailable',
  'selector_not_found',
  'stale_navigation',
  'timed_out',
  'unsupported_action',
  'user_canceled',
  'user_revoked',
  'debugger_detached',
  'cdp_method_blocked',
  'url_scheme_blocked',
  'view_closed',
]));
export type BrowserAutomationErrorCodeV1 = z.infer<typeof BrowserAutomationErrorCodeV1Schema>;
