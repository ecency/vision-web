import { getPostHeaderQueryOptions } from "@ecency/sdk";
import type { QueryClient } from "@tanstack/react-query";
import i18next from "i18next";
import { createPermlink } from "@/utils";
import * as ss from "@/utils/session-storage";
import { isHiveNotFoundError, isHivePostDeletedError } from "@/utils/hive-not-found-error";

const MAX_ATTEMPTS = 10;

/**
 * The posts whose scheduling did not end well: the texts tried under a title, each with its
 * address. The tab keeps them over a reload, which is what many do after an error, and the page
 * itself for a browser that stores nothing.
 */
type Tried = { body: string; permlink: string };
const triedForLater = new Map<string, Tried[]>();
const triedKey = (author: string, title: string) => `scheduling_${author}/${title}`;
const triedWith = (key: string): Tried[] => triedForLater.get(key) ?? ss.get(key) ?? [];
const remember = (key: string, body: string, permlink?: string) => {
  const tried = triedWith(key).filter((one) => one.body !== body);
  if (permlink) {
    tried.push({ body, permlink });
  }
  triedForLater.set(key, tried);
  if (tried.length > 0) {
    ss.set(key, tried);
  } else {
    ss.remove(key);
  }
};

/**
 * A permlink with an ending of its own for a post that waits. It is not on the chain yet, so
 * the plain address would be given to the next post whose title starts with the same words.
 *
 * Another try with the same text gets the same one: the server may have kept the post and only
 * its answer got lost. It refuses the same address, and would send the post twice under two.
 */
export async function findPermlinkForLater(
  queryClient: QueryClient,
  author: string,
  title: string,
  body: string
) {
  const key = triedKey(author, title);
  const tried = triedWith(key).find((one) => one.body === body)?.permlink;
  const first = tried ?? createPermlink(title, true);
  // Before the check, or a second press while it runs would get another one.
  remember(key, body, first);

  const permlink = await findFreePermlink(queryClient, author, title, first);
  if (tried && permlink !== tried) {
    throw new Error(i18next.t("submit.already-scheduled"));
  }
  remember(key, body, permlink);
  return permlink;
}

/** To be called once a post is scheduled, so that the next one gets an address of its own. */
export function forgetPermlinkForLater(author: string, title: string, body: string) {
  remember(triedKey(author, title), body);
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
