import type { BeneficiaryRoute } from "@/entities";
import { isCommunity } from "@/utils/is-community";

// In `src` of the row for an account that the owner of a community has named. A row for the
// community itself needs none. It never reaches the chain: makeCommentOptions leaves it out.
const MARK = "COMMUNITY/";

const isMarked = (row: BeneficiaryRoute) => !!row.src?.startsWith(MARK);

/** Whether the page put this row on a post in `community`, not the author. */
export const isCommunityShare = (row: BeneficiaryRoute, community?: string) =>
  isMarked(row) || (isCommunity(community) && row.account === community);

/** The share that a post in `community` gives because its owner asks for it. */
export const communityShareOf = (rows: BeneficiaryRoute[] | undefined, community?: string) =>
  isCommunity(community)
    ? (rows?.find((row) => row.src === MARK + community) ??
      rows?.find((row) => row.account === community))
    : undefined;

/**
 * The rows of a post in `community` with the share its owner asks for, and without the one of
 * a community that was left. `share` is null when there is none, undefined while not known.
 * Gives back the same list when nothing is to be changed.
 */
export function withCommunityShare(
  rows: BeneficiaryRoute[],
  community: string | undefined,
  share: BeneficiaryRoute | null | undefined
): BeneficiaryRoute[] {
  const mark = community && MARK + community;
  const isStale = (row: BeneficiaryRoute) => isMarked(row) && (row.src !== mark || share === null);

  if (!community || !share) {
    return rows.some(isStale) ? rows.filter((row) => !isStale(row)) : rows;
  }

  // Drafts from before the owner's account was paid hold a row for the community in its place.
  const hasMarked = rows.some((row) => row.src === mark);
  const isReplaced = (row: BeneficiaryRoute) =>
    isMarked(row) || (!hasMarked && row.account === community);

  const own = rows.filter((row) => !isReplaced(row));
  // The author gives that account more already.
  if (own.some((row) => row.account === share.account && row.weight > share.weight)) {
    return own.length === rows.length ? rows : own;
  }

  const wanted = share.account === community ? share : { ...share, src: mark };
  const others = own.filter((row) => row.account !== share.account);
  const isThere = rows.some(
    ({ account, weight, src }) =>
      account === wanted.account && weight === wanted.weight && src === wanted.src
  );
  return isThere && others.length === rows.length - 1 ? rows : [...others, wanted];
}
