
/** Action identity leaf: schema modules and the registry share these constants. */
/**
 * User-invocable Home Discussion intents. People (UI/CLI) and
 * supported Agents reach the same durable discussions through these ids; there
 * is no Agent-specific discussion tool and no second discussion vocabulary.
 *
 * Automatic viewport cursor synchronization, draft synchronization, presence and
 * internal attention loading stay owner-native operations and deliberately have
 * no id here: an automatic foreground read observation must not become a tool
 * that lets an Agent mark a human's messages read.
 *
 * This leaf carries only the ids so the canonical Action id registry can import
 * it without pulling the discussion content schemas into that module graph.
 */
export const DISCUSSION_CREATE_ACTION_ID_V1 = 'discussion.create';
export const DISCUSSION_SECOND_OPINION_START_ACTION_ID_V1 = 'discussion.second_opinion.start';
export const DISCUSSION_REACTION_MUTATE_ACTION_ID_V1 = 'discussion.reaction.mutate';
export const DISCUSSION_ATTACHMENT_REMOVE_ACTION_ID_V1 = 'discussion.attachment.remove';
const DISCUSSION_POST_ACTION_ID_V1 = 'discussion.post';
const DISCUSSION_REPLY_ACTION_ID_V1 = 'discussion.reply';

export function isDiscussionAgentPublicationActionIdV1(actionId: string) {
  return actionId === DISCUSSION_CREATE_ACTION_ID_V1
    || actionId === DISCUSSION_POST_ACTION_ID_V1 || actionId === DISCUSSION_REPLY_ACTION_ID_V1;
}

export const DISCUSSION_ACTION_IDS_V1 = [
  'discussion.list',
  'discussion.get',
  'discussion.settings.get',
  'discussion.settings.set',
  'discussion.read',
  'discussion.attachment.read',
  DISCUSSION_ATTACHMENT_REMOVE_ACTION_ID_V1,
  DISCUSSION_REACTION_MUTATE_ACTION_ID_V1,
  DISCUSSION_CREATE_ACTION_ID_V1,
  DISCUSSION_SECOND_OPINION_START_ACTION_ID_V1,
  DISCUSSION_POST_ACTION_ID_V1,
  DISCUSSION_REPLY_ACTION_ID_V1,
  'discussion.pass',
  'discussion.rename',
  'discussion.archive',
  'discussion.restore',
  'discussion.read_state.set',
  'discussion.participants.list',
  'discussion.candidates.list',
  'discussion.invite',
  'discussion.participant.remove',
  'discussion.participant.policy.set',
  'discussion.leave',
  'discussion.owner.transfer',
  'discussion.access.grants.list',
  'discussion.access.grants.set',
  'discussion.access.grants.remove',
] as const;
