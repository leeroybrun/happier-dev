import { isActionOutcomeUnknownErrorCodeV1, parseActionExecuteFailure, type ActionExecuteFailure } from '../actions/actionExecutionResult.js';
import { AccountKvCipherError, AccountKvReadUnavailableError } from '../crypto/accountKvCipher.js';
import { sameStrictJsonValue } from '../json/strictJsonValue.js';
import { editItemShareV1, emptyItemSharesV1, itemShareAudienceOfV1, ItemSharesUnreadableError, restoreItemSharesV1, type ItemShareAudienceV1,
  type ItemShareKindV1, type ItemSharesV1, type ItemShareStoreV1, type PressedItemSharesV1 } from './itemShareRecordV1.js';
import type { PrincipalRefV1 } from './principal.js';

type Edit = (document: ItemSharesV1) => ItemSharesV1;
/** `narrow` takes people away before the Home is asked, `widen` is the record once the Home accepted.
 * `gained`: the people this placement or move names as new, which is all it adds besides the link itself.
 * `createdId`: the folder the Home made for this press. `preview`: nothing changes, so the record is only read.
 * `follows`: nobody chose the principal here, so an entry that names somebody else, or a record that can't be read, refuses. */
export type ItemShareEditV1 = Readonly<{ narrow: Edit; widen: (document: ItemSharesV1, gained: readonly string[], createdId?: string) => ItemSharesV1; adds: boolean; preview?: true;
  follows?: Readonly<{ id: string; principal: PrincipalRefV1 }> }>;

/** The person's own record for one kind of item, with the Account it belongs to. `needs_key`: this host can't hold it, so the share stays unrecorded. */
export type ItemShareRecordHost =
  | Readonly<{ mode: 'plain' | 'needs_key' }>
  | Readonly<{ mode: 'e2ee'; accountId: string | null; store: ItemShareStoreV1 }>;

const without = (audience: ItemShareAudienceV1, removed: ItemShareAudienceV1): ItemShareAudienceV1 => ({
  accountIds: audience.accountIds.filter(id => !removed.accountIds.includes(id)),
  teamIds: audience.teamIds.filter(id => !removed.teamIds.includes(id)),
  groupIds: audience.groupIds.filter(id => !removed.groupIds.includes(id)),
});
const together = (left: ItemShareAudienceV1, right: ItemShareAudienceV1): ItemShareAudienceV1 => ({
  accountIds: [...left.accountIds, ...right.accountIds], teamIds: [...left.teamIds, ...right.teamIds], groupIds: [...left.groupIds, ...right.groupIds],
});
export const addSharePrincipalV1 = (principal: PrincipalRefV1) => <E extends Readonly<{ audience: ItemShareAudienceV1 }>>(entry: E): E =>
  ({ ...entry, audience: together(entry.audience, itemShareAudienceOfV1([principal])) });
export const dropSharePrincipalV1 = (principal: PrincipalRefV1) => <E extends Readonly<{ audience: ItemShareAudienceV1 }>>(entry: E): E =>
  ({ ...entry, audience: without(entry.audience, itemShareAudienceOfV1([principal])) });
export const itemShareRemovalV1 = (edit: Edit): ItemShareEditV1 => ({ narrow: edit, widen: edit, adds: false });

/** One person, Team or Group enters an item's entry, or leaves it. */
export const shareItemEditV1 = (id: string, principal: PrincipalRefV1): ItemShareEditV1 =>
  ({ narrow: document => document, widen: document => editItemShareV1(document, id, addSharePrincipalV1(principal)), adds: true });
export const unshareItemEditV1 = (id: string, principal: PrincipalRefV1): ItemShareEditV1 =>
  itemShareRemovalV1(document => editItemShareV1(document, id, dropSharePrincipalV1(principal)));

export const itemShareRecordUnavailableV1 = (): ActionExecuteFailure => ({ ok: false, errorCode: 'share_record_unavailable',
  error: 'Your record of what you shared could not be read or saved. Nothing changed. Try again.' });

const followRefused = (error: string): ActionExecuteFailure => ({ ...itemShareRecordUnavailableV1(), error });

const isUnreadableRecord = (error: unknown) => error instanceof ItemSharesUnreadableError
  || error instanceof AccountKvReadUnavailableError
  || error instanceof AccountKvCipherError && error.code === 'account_kv_content_unreadable';

/**
 * Shares an item and keeps the sharer's own record of it. A person leaves the record before the Home is
 * asked and enters it after the Home accepted, so an interruption never leaves somebody recorded who isn't
 * chosen. What is recorded comes from the person's input; for a placement in a folder also from the people the
 * result names as new. `callHome` gets the record as it will be, so a delivery inside the same press needs no
 * second read.
 */
export async function pressItemShareV1<Result>(shares: ItemShareEditV1 & Readonly<{ itemKind: ItemShareKindV1 }>, input: Readonly<{
  openRecord(itemKind: ItemShareKindV1): Promise<ItemShareRecordHost>;
  callHome(shares?: PressedItemSharesV1): Promise<Result>;
  /** How this result says that nothing was shared. A share that throws needs none. */
  readFailure?: (result: Result) => ActionExecuteFailure | null;
  /** The people a placement named as new, and what this press made. */
  readAdded?: (result: Result) => Readonly<{ gained: readonly string[]; createdId?: string }>;
}>): Promise<Result | ActionExecuteFailure> {
  let host: ItemShareRecordHost;
  try { host = await input.openRecord(shares.itemKind); }
  catch { return itemShareRecordUnavailableV1(); }
  if (host.mode === 'plain') return await input.callHome();
  const { narrow, widen, follows } = shares;
  if (follows && host.mode !== 'e2ee') return followRefused('Your record of whose Project this is can\'t be opened here. Nothing changed. Do this in your own Happier app or on your own computer.');
  const unrecorded: PressedItemSharesV1 = { ...widen(emptyItemSharesV1(shares.itemKind), []), unread: true };
  if (host.mode !== 'e2ee') return await input.callHome(unrecorded);
  const { store } = host;
  let previous: ItemSharesV1;
  let narrowed: ItemSharesV1;
  try {
    previous = await store.read();
    const followed = follows && previous.items.find(item => item.id === follows.id);
    if (follows && followed && !sameStrictJsonValue(followed.audience, itemShareAudienceOfV1([follows.principal]))) {
      return followRefused('Your record doesn\'t say that this Project belongs to that Team. Nothing changed. Open the Project in the Happier app to finish sharing it.');
    }
    narrowed = narrow(previous);
    if (!shares.preview && !sameStrictJsonValue(previous, narrowed)) await store.edit(narrow);
  } catch (error) {
    // This device can't read the record, so it admits nobody here, and ending a share needs nothing from it. An entry
    // another device can still read stays; then the Home alone keeps the share ended. After a short outage the entry
    // follows the person's removal.
    if (isUnreadableRecord(error) && !shares.adds) {
      const result = await input.callHome(unrecorded);
      if (!shares.preview && !input.readFailure?.(result)) await store.edit(narrow).catch(() => undefined);
      return result;
    }
    return itemShareRecordUnavailableV1();
  }
  if (shares.preview) return await input.callHome(widen(narrowed, []));
  const settle = async (failure: ActionExecuteFailure | null, gained: readonly string[] = [], createdId?: string) => {
    // An unknown outcome keeps the narrower record: the item then waits for a share instead of reaching somebody.
    if (failure && isActionOutcomeUnknownErrorCodeV1(failure.errorCode)) return;
    // The Home can save a share and only its key be refused; then the person's choice stands.
    const refused = failure !== null && failure.effectAttempted !== true;
    // The Home already answered. A share that couldn't be recorded shows as waiting and can be finished by its owner.
    await store.edit(current => refused ? restoreItemSharesV1(current, previous, narrowed) : widen(current, gained, createdId)).catch(() => undefined);
  };
  let result: Result;
  try { result = await input.callHome(widen(narrowed, [])); }
  catch (error) {
    const failure = parseActionExecuteFailure(error);
    if (failure) await settle(failure);
    throw error;
  }
  const added = input.readAdded?.(result);
  await settle(input.readFailure?.(result) ?? null, added?.gained, added?.createdId);
  return result;
}
