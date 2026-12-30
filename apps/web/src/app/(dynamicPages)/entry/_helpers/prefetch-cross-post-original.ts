import { getCrossPostOriginal } from "@ecency/sdk";
import type { Entry } from "@/entities";
import { EcencyEntriesCacheManagement } from "@/core/caches";
import { isTakenDownAccount } from "@/core/dmca-accounts";
import { isTakenDownPost } from "@/core/dmca-posts";
import { prefetchQuery } from "@/core/react-query";

/** It starts when the post itself is there, so it can not take as long again. */
const ORIGINAL_TIMEOUT_MS = 4_000;

/**
 * The post that `entry` is a cross-post of, for the page and its head, which
 * share one read. Null when `entry` is not a cross-post, and when the original
 * can not be shown (gone, taken down, a reply, a cross-post too): the page is
 * then the one of the cross-post alone.
 */
export async function prefetchCrossPostOriginal(entry: Entry): Promise<Entry | null> {
  const source = getCrossPostOriginal(entry);
  // Its own address shows a notice instead of it, so nothing else may show it.
  if (!source || isTakenDownAccount(source.author) || isTakenDownPost(source.author, source.permlink)) {
    return null;
  }

  const original = await prefetchQuery(
    EcencyEntriesCacheManagement.getEntryQueryByPath(source.author, source.permlink),
    { timeoutMs: ORIGINAL_TIMEOUT_MS }
  );
  return original?.body && !original.parent_author && !getCrossPostOriginal(original)
    ? original
    : null;
}
