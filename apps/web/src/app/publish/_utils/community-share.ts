import type { BeneficiaryRoute } from "@/entities";
import { isCommunity } from "@/utils/is-community";

// In `src` of the row that a community asks for: which one and, when the author gave that account a
// share already, how much: "COMMUNITY/hive-123456/300". Older drafts have none for the community's
// own account. It never reaches the chain: makeCommentOptions leaves it out.
const MARK = "COMMUNITY/";

const isMarked = (row: BeneficiaryRoute) => !!row.src?.startsWith(MARK);
const markOf = (row: BeneficiaryRoute) => {
  const [, community, own] = isMarked(row) ? row.src!.split("/") : [];
  return { community, own: Number(own) || 0 };
};
/** What is left of a row when the share of the community goes. */
const withoutShare = (row: BeneficiaryRoute): BeneficiaryRoute[] => {
  const { own } = markOf(row);
  return own > 0 ? [{ account: row.account, weight: own }] : [];
};

/** The rows that the author of a post in `community` has chosen, not the page. */
export const authorsRows = (rows: BeneficiaryRoute[], community?: string) =>
  rows.flatMap((row) =>
    isMarked(row) || (isCommunity(community) && row.account === community)
      ? withoutShare(row)
      : row
  );

/** The share that a post in `community` gives because its owner asks for it. */
export const communityShareOf = (rows: BeneficiaryRoute[] | undefined, community?: string) =>
  isCommunity(community)
    ? (rows?.find((row) => markOf(row).community === community) ??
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
  const isStale = (row: BeneficiaryRoute) =>
    isMarked(row) && (markOf(row).community !== community || share === null);

  if (!community || !share) {
    return rows.some(isStale)
      ? rows.flatMap((row) => (isStale(row) ? withoutShare(row) : row))
      : rows;
  }

  // Older drafts hold what the community asks for in a row for the community, without a mark.
  // Another amount is the author's own.
  const hasMarked = rows.some((row) => markOf(row).community === community);
  const isReplaced = (row: BeneficiaryRoute) =>
    isMarked(row) || (!hasMarked && row.account === community && row.weight === share.weight);

  const own = rows.flatMap((row) => (isReplaced(row) ? withoutShare(row) : row));
  const authors = own.find((row) => row.account === share.account);
  // The author gives that account more already.
  if (authors && authors.weight > share.weight) {
    return rows.some(isReplaced) ? own : rows;
  }

  const src = MARK + community + (authors ? `/${authors.weight}` : "");
  const wanted = { ...share, src };
  const others = own.filter((row) => row.account !== share.account);
  const isThere = rows.some(
    ({ account, weight, src }) =>
      account === wanted.account && weight === wanted.weight && src === wanted.src
  );
  return isThere && others.length === rows.length - 1 ? rows : [...others, wanted];
}
