import { getPostHeaderQueryOptions } from "@ecency/sdk";
import type { QueryClient } from "@tanstack/react-query";
import i18next from "i18next";
import { createPermlink } from "@/utils";
import { isHiveNotFoundError, isHivePostDeletedError } from "@/utils/hive-not-found-error";

const MAX_ATTEMPTS = 10;

/**
 * A permlink with an ending of its own for a post that waits. It is not on the chain yet, so
 * the plain address would be given to the next post whose title starts with the same words.
 */
export function findPermlinkForLater(queryClient: QueryClient, author: string, title: string) {
  return findFreePermlink(queryClient, author, title, createPermlink(title, true));
}

/**
 * A permlink the author has no post at yet. A comment sent to a permlink in use
 * edits the post there, so only the node's own answer that there is none counts
 * as free. Any other failure throws, and nothing must be sent.
 */
export async function findFreePermlink(
  queryClient: QueryClient,
  author: string,
  title: string,
  first = createPermlink(title)
): Promise<string> {
  let permlink = first;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      const existing = await queryClient.fetchQuery({
        ...getPostHeaderQueryOptions(author, permlink),
        // Never an earlier answer: the author may have published since.
        staleTime: 0
      });
      if (!existing) {
        return permlink;
      }
    } catch (e) {
      if (isHiveNotFoundError(e)) {
        return permlink;
      }
      // The address of a post the node knows as deleted is not used again.
      if (!isHivePostDeletedError(e)) {
        throw new Error(i18next.t("submit.permlink-check-failed"), { cause: e });
      }
    }
    permlink = createPermlink(title, true);
  }

  throw new Error(i18next.t("submit.permlink-check-failed"));
}
