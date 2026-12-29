import { getQueryClient, QueryKeys } from "@/modules/core";
import type { AccountBookmark } from "../../types";

/** The changes that are on their way. The answers of two of them may come in any order. */
const running = new Set<{ username: string; isAlone: boolean }>();

/**
 * Sends a change of the bookmarks. Its answer holds all of them, which saves reading a long
 * list page by page once more. "It is one already" and "it is gone already" hold none.
 */
export async function changeBookmarks(username: string, send: () => Promise<unknown>) {
  const change = { username, isAlone: true };
  for (const other of running) {
    if (other.username === username) {
      other.isAlone = change.isAlone = false;
    }
  }
  running.add(change);

  try {
    const answer = await send();
    const client = getQueryClient();
    const queryKey = QueryKeys.accounts.bookmarks(username);

    if (change.isAlone && Array.isArray(answer)) {
      // A read that is on its way started before the change.
      await client.cancelQueries({ queryKey, exact: true });
      client.setQueryData<AccountBookmark[]>(queryKey, answer);
    } else {
      void client.invalidateQueries({ queryKey });
    }
    void client.invalidateQueries({ queryKey: QueryKeys.accounts.bookmarksInfinite(username) });
    return answer;
  } finally {
    running.delete(change);
  }
}
