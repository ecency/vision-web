import { queryOptions } from "@tanstack/react-query";
import { CONFIG, QueryKeys } from "@/modules/core";
import { CommentHistory } from "../types/comment-history";
import { EMPTY_COMMENT_HISTORY, isListedPost } from "../utils/listed-post";

export function getCommentHistoryQueryOptions(author: string, permlink: string, onlyMeta = false) {
  return queryOptions({
    queryKey: QueryKeys.posts.commentHistory(author, permlink, onlyMeta),
    queryFn: async ({ signal }) => {
      if (isListedPost(author, permlink)) {
        return EMPTY_COMMENT_HISTORY;
      }

      const response = await fetch(CONFIG.privateApiHost + "/private-api/comment-history", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          author,
          permlink,
          onlyMeta: onlyMeta ? "1" : "",
        }),
        signal,
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch comment history: ${response.status}`);
      }

      return response.json() as Promise<CommentHistory>;
    },
    enabled: !!author && !!permlink,
  });
}
