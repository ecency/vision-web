import { CONFIG, getBoundFetch, getQueryClient, QueryKeys } from "@/modules/core";
import { useMutation } from "@tanstack/react-query";

interface Payload {
  author: string;
  permlink: string;
}

export function useBookmarkAdd(
  username: string | undefined,
  code: string | undefined,
  onSuccess: () => void,
  onError: (e: Error) => void
) {
  return useMutation({
    mutationKey: ["accounts", "bookmarks", "add", username],
    mutationFn: async ({ author, permlink }: Payload) => {
      if (!username || !code) {
        throw new Error("[SDK][Account][Bookmarks] – missing auth");
      }

      const fetchApi = getBoundFetch();
      const response = await fetchApi(
        CONFIG.privateApiHost + "/private-api/bookmarks-add",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            author,
            permlink,
            code,
          }),
        }
      );
      // 409: it is a bookmark already.
      if (!response.ok && response.status !== 409) {
        throw new Error(`Failed to add bookmark: ${response.status}`);
      }
      return response.json();
    },
    onSuccess: () => {
      onSuccess();
      const qc = getQueryClient();
      qc.invalidateQueries({ queryKey: QueryKeys.accounts.bookmarks(username) });
      qc.invalidateQueries({ queryKey: QueryKeys.accounts.bookmarksInfinite(username) });
    },
    onError,
  });
}
