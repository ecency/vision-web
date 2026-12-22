import { formatError } from "@/api/format-error";
import { EcencyEntriesCacheManagement } from "@/core/caches";
import { Entry } from "@/entities";
import { error } from "@/features/shared";
import { isHiveNotFoundError } from "@/utils/hive-not-found-error";
import { useQueryClient } from "@tanstack/react-query";
import i18next from "i18next";
import { useEffect, useRef } from "react";

/**
 * Loads the post to edit, once per post, and hands it over: `undefined` when there is
 * no such post. Always asks the node, because a cached copy may hold the text from
 * before the author's last edit. A request that failed proves nothing about the post,
 * so it is only shown.
 */
export function useEntryDetector(
  username: string | undefined,
  permlink: string | undefined,
  onEntryDetected: (entry?: Entry) => void
) {
  const queryClient = useQueryClient();
  const author = username?.replace("@", "");

  const onEntryDetectedRef = useRef(onEntryDetected);
  useEffect(() => {
    onEntryDetectedRef.current = onEntryDetected;
  });

  useEffect(() => {
    if (!author || !permlink) {
      return;
    }

    let left = false;

    // fetchQuery does not retry unless told to
    const retry = (failures: number, e: unknown) => failures < 2 && !isHiveNotFoundError(e);

    const load = async () => {
      const entry = await queryClient.fetchQuery({
        ...EcencyEntriesCacheManagement.getEntryQueryByPath(author, permlink),
        staleTime: 0,
        retry
      });
      return entry
        ? await queryClient.fetchQuery({
            ...EcencyEntriesCacheManagement.getNormalizedPostQuery(entry),
            staleTime: 0,
            retry
          })
        : undefined;
    };

    load()
      .catch((e) => {
        if (isHiveNotFoundError(e)) {
          return undefined;
        }
        throw e;
      })
      .then(
        (entry) => {
          if (!left) {
            onEntryDetectedRef.current(entry ?? undefined);
          }
        },
        (e) => {
          if (!left) {
            error(formatError(e)[0] || i18next.t("g.server-error"));
          }
        }
      );

    return () => {
      left = true;
    };
  }, [author, permlink, queryClient]);
}
