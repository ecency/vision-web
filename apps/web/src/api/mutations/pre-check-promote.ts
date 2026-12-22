"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Entry } from "@/entities";
import { getPostHeaderQueryOptions, getPromotedPost } from "@ecency/sdk";
import i18next from "i18next";
import { error } from "@/features/shared";
import { formatError } from "../format-error";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { ensureValidTokenWithin } from "@/utils";

export function usePreCheckPromote(onSuccess: () => void) {
  const { activeUser } = useActiveAccount();
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ["preCheckPromote"],
    mutationFn: async (path: string) => {
      const [author, permlink] = path.replace("@", "").split("/");

      // Check if post is valid - always fetch fresh data
      let post: Entry | null;
      try {
        post = await queryClient.fetchQuery({
          ...getPostHeaderQueryOptions(author, permlink),
          staleTime: 0 // Force fresh fetch to ensure post exists
        });
      } catch (e) {
        post = null;
      }

      if (!post || !post.author) {
        throw new Error(i18next.t("redeem-common.post-error"));
      }

      // Points are spent next, so a check that failed must not pass for "not
      // promoted" (that is an empty answer).
      let promoted: Awaited<ReturnType<typeof getPromotedPost>>;
      try {
        promoted = await getPromotedPost(
          await ensureValidTokenWithin(activeUser!.username, 30_000),
          author,
          permlink
        );
      } catch (e) {
        throw new Error(i18next.t("redeem-common.promoted-check-failed"));
      }
      if (promoted) {
        throw new Error(i18next.t("redeem-common.post-promoted-exists"));
      }

      return;
    },
    onSuccess,
    onError: (e) => error(...formatError(e))
  });
}
