import { getQueryClient, QueryKeys } from "@/modules/core";
import type { AccountBookmark } from "../../types";

/**
 * After a change of the bookmarks. The answer holds all of them, which saves reading a long
 * list page by page once more. "It is one already" and "it is gone already" hold none.
 */
export async function applyBookmarks(username: string | undefined, answer: unknown): Promise<void> {
  const client = getQueryClient();
  const queryKey = QueryKeys.accounts.bookmarks(username);

  if (Array.isArray(answer)) {
    // A read that is on its way started before the change.
    await client.cancelQueries({ queryKey, exact: true });
    client.setQueryData<AccountBookmark[]>(queryKey, answer);
  } else {
    void client.invalidateQueries({ queryKey });
  }
  void client.invalidateQueries({ queryKey: QueryKeys.accounts.bookmarksInfinite(username) });
}
