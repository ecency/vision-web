import { getPostHeaderQueryOptions } from "@ecency/sdk";
import type { QueryClient } from "@tanstack/react-query";
import i18next from "i18next";
import { createPermlink } from "@/utils";
import { isHiveNotFoundError } from "@/utils/hive-not-found-error";

const MAX_ATTEMPTS = 10;

// The node's answer for a post that was there once. Its address is not reused.
const POST_WAS_DELETED = /Assert Exception:.*\bPost\b.*was deleted/i;

/**
 * A permlink the author has no post at yet. A comment sent to a permlink in use
 * edits the post there, so only the node's own answer that there is none counts
 * as free. Any other failure throws, and nothing must be sent.
 */
export async function findFreePermlink(
  queryClient: QueryClient,
  author: string,
  title: string
): Promise<string> {
  let permlink = createPermlink(title);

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
      if (!POST_WAS_DELETED.test(String((e as Error | undefined)?.message ?? ""))) {
        throw new Error(i18next.t("submit.permlink-check-failed"), { cause: e });
      }
    }
    permlink = createPermlink(title, true);
  }

  throw new Error(i18next.t("submit.permlink-check-failed"));
}
