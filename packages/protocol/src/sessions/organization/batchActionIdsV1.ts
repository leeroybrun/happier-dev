import type { SessionOrganizationBatchOpKindV1 } from './batch.js';
import { SESSION_ATTENTION_SET_ACTION_ID } from './attentionActionIdsV1.js';

/** The Action whose grant admits each op; scoped credentials are checked per op, never by route. */
export const SESSION_ORGANIZATION_BATCH_OP_ACTION_IDS_V1 = {
  pin: 'session.organization.pin.set',
  attentionStanding: SESSION_ATTENTION_SET_ACTION_ID,
  tags: 'session.tags.set',
  folder: 'session.folder.set',
} as const satisfies Record<SessionOrganizationBatchOpKindV1, string>;
