import type { InfiniteData, QueryClient, QueryKey } from "@tanstack/react-query";
import { getQueryClient } from "@/modules/core";
import { entryKey } from "@/modules/posts/utils/normalize-entry";
import type { SearchResponse } from "./types/search-response";

/** A list that ended still says how many posts match. This one lost the place, or failed. */
const isLost = (page: SearchResponse) => page.hits === 0;

/**
 * One page of a search that is read by cursor.
 *
 * The service keeps the place of a reader for a short time only. After that it
 * answers with a success that nothing matches, which looks like the end of the
 * list. The search is then started again and followed to where the reader is.
 * When that fails too the page is an error, so the list has not ended.
 */
export async function readSearchPage(
  read: (cursor?: string) => Promise<SearchResponse>,
  cursor: string | undefined,
  queryKey: QueryKey,
  // The older versions of the library do not say which client asks.
  client: QueryClient = getQueryClient()
): Promise<SearchResponse> {
  const page = await read(cursor);
  if (!cursor || !isLost(page)) {
    return page;
  }

  const shown = client.getQueryData<InfiniteData<SearchResponse>>(queryKey)?.pages ?? [];
  // Not so while the whole list is read again: its cursors are new, and the pages the old ones.
  if (shown[shown.length - 1]?.scroll_id === cursor) {
    let next = await read();
    for (let i = 0; i < shown.length && next.scroll_id; i++) {
      next = await read(next.scroll_id);
    }
    if (!isLost(next)) {
      // Posts that came on top meanwhile have moved the others down.
      const seen = new Set(shown.flatMap(({ results }) => results.map(entryKey)));
      return { ...next, results: next.results.filter((row) => !seen.has(entryKey(row))) };
    }
  }

  throw new Error("[SDK][Search] The next results could not be read");
}
