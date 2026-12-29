import { getQueryClient, QueryKeys } from "@/modules/core";
import type { Entry } from "../types";
import type { QueryClient } from "@tanstack/react-query";

/** Signing may take as long as this, with a key to type or a wallet on a phone. */
const SIGNING_MS = 10 * 60_000;
/** Until when a node may still answer a thread as it was before an operation: the operation itself lives that long. */
const CHANGE_LIFETIME_MS = 60_000;
/** After this a reply that no node has did not get into a block. */
const REPLY_LIFETIME_MS = 10 * 60_000;

interface RecentChange {
  /** the new values, or `null` for a deleted one */
  change: Partial<Entry> | null;
  until: number;
  /** what was shown before it */
  shown?: Partial<Entry>;
  /** the change before this one, which counts again when this one fails */
  before?: RecentChange;
  hasFailed?: boolean;
}

/** What was edited or deleted here a moment ago, by `author/permlink`. */
const recentChanges = new Map<string, RecentChange>();

/** Lets go of what every node has by now. A deleted comment is in no answer that could remind of it. */
function forgetOldChanges() {
  for (const [id, { until }] of recentChanges) {
    if (until <= Date.now()) recentChanges.delete(id);
  }
}

/**
 * Remembers a change that is on its way; `shown` are the values from before it. Gives what to call
 * when it was sent: from then on it takes a minute at most until every node has it. And `forget` for
 * when it failed: the change before it, or else what the nodes answer, counts again. That gives the
 * values to show then, or nothing when the change was not the last one any more.
 */
export function rememberDiscussionChange(
  author: string,
  permlink: string,
  change: Partial<Entry> | null,
  shown?: Partial<Entry>
) {
  const id = `${author}/${permlink}`;
  forgetOldChanges();
  const recent: RecentChange = {
    change,
    until: Date.now() + SIGNING_MS,
    shown,
    before: recentChanges.get(id)
  };
  recentChanges.set(id, recent);

  const wasSent = () => {
    recent.until = Date.now() + CHANGE_LIFETIME_MS;
  };

  const forget = (): Partial<Entry> | null | undefined => {
    recent.hasFailed = true;
    const now = recentChanges.get(id);
    // It is gone when a thread was read after its time.
    if (now && now !== recent) return undefined;
    let last: RecentChange | undefined = recent;
    let before: Partial<Entry> | undefined;
    while (last?.hasFailed) {
      before = last.shown;
      last = last.before;
    }
    if (last) {
      recentChanges.set(id, last);
      return last.change;
    }
    recentChanges.delete(id);
    return before;
  };

  return { wasSent, forget };
}

export type RememberedChange = ReturnType<typeof rememberDiscussionChange>;

/**
 * A thread as a node answered it, with what was done here since: replies that wait for a block are
 * still on it, a comment deleted a moment ago is not, and an edited one has its new text.
 */
export function withRecentChanges(answer: Entry[], cached: Entry[] | undefined): Entry[] {
  forgetOldChanges();
  const known = new Set(answer.map((entry) => `${entry.author}/${entry.permlink}`));
  const waiting = (cached ?? []).filter(
    (entry) =>
      entry.is_optimistic === true &&
      !known.has(`${entry.author}/${entry.permlink}`) &&
      !(Date.parse(`${entry.created}Z`) < Date.now() - REPLY_LIFETIME_MS)
  );
  if (!waiting.length && !recentChanges.size) return answer;

  return [...answer, ...waiting].flatMap((entry) => {
    const recent = recentChanges.get(`${entry.author}/${entry.permlink}`);
    if (!recent) return [entry];
    return recent.change ? [{ ...entry, ...recent.change }] : [];
  });
}

/**
 * Reads the lists of a thread again after a change that failed. What they showed before it can be
 * from another change that failed since.
 */
export function rereadDiscussion(rootAuthor: string, rootPermlink: string, qc?: QueryClient) {
  void (qc ?? getQueryClient()).invalidateQueries({
    queryKey: QueryKeys.posts.discussionsPrefix(rootAuthor, rootPermlink),
  });
}

/** Changes one entry of a thread in all its lists, and gives its values from before. */
export function updateDiscussionEntry(
  author: string,
  permlink: string,
  change: Partial<Entry>,
  rootAuthor: string,
  rootPermlink: string,
  qc?: QueryClient
): Partial<Entry> | undefined {
  const queryClient = qc ?? getQueryClient();
  const isThis = (entry: Entry) => entry.author === author && entry.permlink === permlink;
  const lists = queryClient.getQueriesData<Entry[]>({
    queryKey: QueryKeys.posts.discussionsPrefix(rootAuthor, rootPermlink),
  });

  let before: Partial<Entry> | undefined;
  for (const [queryKey, data] of lists) {
    const entry = data?.find(isThis);
    if (!data || !entry) continue;
    before ??= Object.fromEntries(
      Object.keys(change).map((name) => [name, entry[name as keyof Entry]])
    );
    queryClient.setQueryData<Entry[]>(
      queryKey,
      data.map((item) => (isThis(item) ? { ...item, ...change } : item))
    );
  }
  return before;
}

/**
 * Adds an optimistic entry to all discussions caches for the given root post.
 * Uses predicate matching to find all sort order variants.
 */
export function addOptimisticDiscussionEntry(
  entry: Entry,
  rootAuthor: string,
  rootPermlink: string,
  qc?: QueryClient
) {
  const queryClient = qc ?? getQueryClient();
  const queries = queryClient.getQueriesData<Entry[]>({
    predicate: (query) => {
      const key = query.queryKey;
      return (
        Array.isArray(key) &&
        key[0] === "posts" &&
        key[1] === "discussions" &&
        key[2] === rootAuthor &&
        key[3] === rootPermlink
      );
    },
  });

  for (const [queryKey, data] of queries) {
    if (data) {
      queryClient.setQueryData<Entry[]>(queryKey, [entry, ...data]);
    }
  }
}

/**
 * Removes an entry from all discussions caches for the given root post.
 * Returns the previous state for rollback.
 */
export function removeOptimisticDiscussionEntry(
  author: string,
  permlink: string,
  rootAuthor: string,
  rootPermlink: string,
  qc?: QueryClient
): Map<readonly unknown[], Entry[]> {
  const queryClient = qc ?? getQueryClient();
  const snapshots = new Map<readonly unknown[], Entry[]>();

  const queries = queryClient.getQueriesData<Entry[]>({
    predicate: (query) => {
      const key = query.queryKey;
      return (
        Array.isArray(key) &&
        key[0] === "posts" &&
        key[1] === "discussions" &&
        key[2] === rootAuthor &&
        key[3] === rootPermlink
      );
    },
  });

  for (const [queryKey, data] of queries) {
    if (data) {
      snapshots.set(queryKey, data);
      queryClient.setQueryData<Entry[]>(
        queryKey,
        data.filter(
          (e) => e.author !== author || e.permlink !== permlink
        )
      );
    }
  }

  return snapshots;
}

/**
 * Restores discussion cache snapshots (for rollback on error).
 */
export function restoreDiscussionSnapshots(
  snapshots: Map<readonly unknown[], Entry[]>,
  qc?: QueryClient
) {
  const queryClient = qc ?? getQueryClient();
  for (const [queryKey, data] of snapshots) {
    queryClient.setQueryData<Entry[]>(queryKey, data);
  }
}

/**
 * Updates a specific entry in the SDK entry cache.
 * Returns the previous entry for rollback.
 */
export function updateEntryInCache(
  author: string,
  permlink: string,
  updates: Partial<Entry>,
  qc?: QueryClient
): Entry | undefined {
  const queryClient = qc ?? getQueryClient();
  const path = `/@${author}/${permlink}`;
  const previous = queryClient.getQueryData<Entry>(QueryKeys.posts.entry(path));

  if (previous) {
    queryClient.setQueryData<Entry>(QueryKeys.posts.entry(path), {
      ...previous,
      ...updates,
    });
  }

  return previous;
}

/**
 * Restores an entry in cache (for rollback on error).
 */
export function restoreEntryInCache(
  author: string,
  permlink: string,
  entry: Entry,
  qc?: QueryClient
) {
  const queryClient = qc ?? getQueryClient();
  const path = `/@${author}/${permlink}`;
  queryClient.setQueryData<Entry>(QueryKeys.posts.entry(path), entry);
}
