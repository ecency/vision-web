import {
  entryKey,
  getAccountPostsQueryOptions,
  getDiscussionQueryOptions,
  type Entry
} from "@ecency/sdk";
import { IdentifiableEntry, ThreadItemEntry } from "./identifiable-entry";
import { FetchQueryOptions } from "@tanstack/query-core";
import { ProfileFilter } from "@/enums";
import { QueryIdentifiers } from "@/core/react-query";
import { getQueryClient } from "@/core/react-query";

/** A reload asks the server for every part of the answer, however fresh the cached one is. */
export async function fetchThreads(
  host: string,
  lastContainer?: ThreadItemEntry,
  isReload = false
): Promise<IdentifiableEntry[]> {
  const fresh = isReload ? { staleTime: 0 } : {};
  let nextThreadContainers = (await getQueryClient().fetchQuery({
    ...getAccountPostsQueryOptions(
      host,
      ProfileFilter.posts,
      lastContainer?.author,
      lastContainer?.permlink,
      1
    ),
    ...fresh
  })) as IdentifiableEntry[];
  nextThreadContainers = nextThreadContainers?.map((c) => {
    c.id = entryKey(c);
    c.host = host;
    return c;
  });

  if (!nextThreadContainers || nextThreadContainers.length === 0) {
    return [];
  }

  const threadItems = await getQueryClient().fetchQuery({
    ...getDiscussionQueryOptions(host, nextThreadContainers[0].permlink),
    ...fresh
  });

  // If no discussion need to fetch next container
  if (Object.values(threadItems || {}).length === 1) {
    return fetchThreads(host, nextThreadContainers[0], isReload);
  }

  const flattenThreadItems = (Object.values(threadItems ?? {}) as Entry[])
    // Filter only parent thread items
    .filter(
      ({ parent_author, parent_permlink }) =>
        parent_author === nextThreadContainers[0].author &&
        parent_permlink === nextThreadContainers[0].permlink
    );

  return flattenThreadItems
    .map((item) => ({
      ...item,
      id: entryKey(item),
      host,
      container: nextThreadContainers[0],
      parent: flattenThreadItems.find(
        (i) =>
          i.author === item.parent_author &&
          i.permlink === item.parent_permlink &&
          i.author !== host
      )
    }))
    .filter((i) => i.container.id !== i.id);
}

export function threadsQuery(
  host: string,
  lastContainer?: ThreadItemEntry,
  isReload = false
): FetchQueryOptions<ThreadItemEntry[]> {
  return {
    queryKey: [QueryIdentifiers.THREADS, { host, lastContainer }],
    queryFn: () => fetchThreads(host, lastContainer, isReload),
    ...(isReload && { staleTime: 0 })
  };
}
