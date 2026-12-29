import { getAccountFullQueryOptions } from "@ecency/sdk";
import type { QueryClient } from "@tanstack/react-query";
import i18next from "i18next";
import { formatError } from "@/api/format-error";
import { info } from "@/features/shared";
import { ecencyMayPost } from "@/providers/sdk/ecency-may-post";
import { askForPostingPermission } from "@/providers/sdk/web-broadcast-adapter";

/**
 * A scheduled post is sent by Ecency itself, which the chain takes only when its author has
 * given it the permission to post. Somebody who signs with an extension may never have done so.
 */
export async function ensureEcencyMayPost(queryClient: QueryClient, username: string) {
  const account = await queryClient.fetchQuery({
    ...getAccountFullQueryOptions(username),
    // Never an earlier answer: the permission may have been given or taken back since.
    staleTime: 0
  });
  if (!account) {
    throw new Error(i18next.t("g.server-error"));
  }
  if (ecencyMayPost(account.posting)) {
    return;
  }

  const reason = i18next.t("submit.schedule-needs-permission");
  info(reason);
  if (!(await askForPostingPermission(username))) {
    throw new Error(reason);
  }
}

/** An error with the reason the server gave for not taking a scheduled post. */
export function scheduleError(e: unknown): Error {
  const { status, data } = (e ?? {}) as { status?: number; data?: { message?: unknown } };
  if (status === 409) {
    // It has a post at this address, which only an earlier try can have brought there.
    return new Error(i18next.t("submit.already-scheduled"), { cause: e });
  }
  const said = data?.message;
  const message = typeof said === "string" && said ? said : formatError(e)[0];
  return new Error(message || i18next.t("g.server-error"), { cause: e });
}
