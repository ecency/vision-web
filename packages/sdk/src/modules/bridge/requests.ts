import { CONFIG, withTimeoutSignal } from "@/modules/core";
import { callRPC, callRPCWithFallback } from "@/modules/core/hive-tx";
import { AccountRelationship, Profile } from "@/modules/accounts/types";
import { Community } from "@/modules/communities/types/community";
import {
  AccountSubscription,
  normalizeAccountSubscriptions,
  Subscription
} from "@/modules/communities/types/subscription";
import { Entry } from "@/modules/posts/types";
import { getCrossPostOriginal } from "@/modules/posts/utils/cross-post-original";
import { filterDmcaEntry } from "@/modules/posts/utils/filter-dmca-entries";
import { normalizeEntry } from "@/modules/posts/utils/normalize-entry";

type BridgeParams = Record<string, unknown> | unknown[];

export function bridgeApiCall<T>(endpoint: string, params: BridgeParams, signal?: AbortSignal): Promise<T> {
  return callRPC(`bridge.${endpoint}`, params, undefined, undefined, signal) as Promise<T>;
}

/**
 * How many of the strongest voters a single-post read asks for (bridge v2
 * `top_votes`). A v1 answer gets them derived by normalizeEntry instead.
 */
export const POST_TOP_VOTES = 5;

/** Params only the v2 methods accept: v1 rejects them as unexpected keywords. */
const BRIDGE_V2_ONLY_PARAMS = ["top_votes"];

/**
 * Vote-free bridge read: `bridge.<endpoint>_v2`, with `bridge.<endpoint>` as
 * the per-node fallback for nodes that do not serve v2 yet (see
 * `callRPCWithFallback`). The v1 request drops the v2-only params
 * (`top_votes`), which v1 rejects. The raw result comes back in either shape;
 * run it through `normalizeEntry`.
 *
 * Endpoints: get_post, get_ranked_posts, get_account_posts, get_discussion.
 */
export async function bridgeV2Call<T>(
  endpoint: "get_post" | "get_ranked_posts" | "get_account_posts" | "get_discussion",
  params: Record<string, unknown>,
  signal?: AbortSignal,
  onAnswer?: (node: string) => void,
  /** Per-attempt timeout (ms) and retry count; the SDK defaults when omitted. */
  limits: { timeout?: number; retry?: number } = {}
): Promise<T> {
  const v1Params: Record<string, unknown> = { ...params };
  for (const key of BRIDGE_V2_ONLY_PARAMS) delete v1Params[key];
  const { result } = await callRPCWithFallback<T>(
    { method: `bridge.${endpoint}_v2`, params },
    { method: `bridge.${endpoint}`, params: v1Params },
    { signal, onAnswer, timeout: limits.timeout, retry: limits.retry }
  );
  return result;
}

/** One post, normalized and validated, without resolving what it refers to. */
async function readPost(
  author: string,
  permlink: string,
  observer: string,
  signal?: AbortSignal
): Promise<Entry | undefined> {
  const resp = await bridgeV2Call<Entry | null>("get_post", {
    author,
    permlink,
    observer,
    top_votes: POST_TOP_VOTES,
  }, signal);

  return resp ? validateEntry(normalizeEntry(resp, observer)) : undefined;
}

/**
 * Attach a cross-post's original as `original_entry`. Not a reply and not
 * another cross-post: those are not what a page shows as the original either.
 */
export async function resolvePost(
  post: Entry,
  observer: string,
  num?: number,
  signal?: AbortSignal
): Promise<Entry> {
  const source = getCrossPostOriginal(post);
  // The address of a post by a listed account shows a notice, so no card shows the post.
  if (!source || CONFIG.dmcaAccounts.includes(source.author)) {
    return { ...post, num };
  }

  try {
    const original = await readPost(source.author, source.permlink, observer, signal);
    if (original && !original.parent_author && !getCrossPostOriginal(original)) {
      return {
        ...post,
        original_entry: filterDmcaEntry({ ...original, num }) as Entry,
        num,
      };
    }
    return post;
  } catch {
    return post;
  }
}

/** A list does not wait longer than this for the originals of its cross-posts. */
const ORIGINALS_TIMEOUT_MS = 3_000;

/**
 * The rows of a list, each cross-post with its original (one get_post per
 * cross-post). One that can not be read in time stays as it is.
 */
export async function withOriginals(
  posts: Entry[],
  observer: string,
  signal?: AbortSignal
): Promise<Entry[]> {
  if (!posts.some(getCrossPostOriginal)) {
    return posts;
  }
  const inTime = withTimeoutSignal(ORIGINALS_TIMEOUT_MS, signal);
  return Promise.all(
    posts.map((post) => (getCrossPostOriginal(post) ? resolvePost(post, observer, undefined, inTime) : post))
  );
}

/**
 * Normalize a page of bridge rows and, when `resolve` is set, attach each
 * cross-post's original. A caller that shows only the row itself (author,
 * permlink, title, thumbnail) passes false and skips those extra reads.
 */
async function resolvePosts(
  posts: Entry[],
  observer: string,
  signal?: AbortSignal,
  resolve = true
): Promise<Entry[]> {
  const validatedPosts = posts.map((p) => validateEntry(normalizeEntry(p, observer)));
  return filterDmcaEntry(
    resolve ? await withOriginals(validatedPosts, observer, signal) : validatedPosts
  ) as Entry[];
}

export async function getPostsRanked(
  sort: string,
  start_author: string = "",
  start_permlink: string = "",
  limit: number = 20,
  tag: string = "",
  observer: string = "",
  signal?: AbortSignal,
  resolve = true
): Promise<Entry[] | null> {
  const resp = await bridgeV2Call<Entry[] | null>("get_ranked_posts", {
    sort,
    start_author,
    start_permlink,
    limit,
    tag,
    observer,
  }, signal);

  if (Array.isArray(resp)) {
    return resolvePosts(resp, observer, signal, resolve);
  }

  if (resp != null) {
    console.warn(
      `[SDK] get_ranked_posts returned ${typeof resp} instead of an array for sort=${sort}; treating as no results.`
    );
  }

  return null;
}

export async function getAccountPosts(
  sort: string,
  account: string,
  start_author: string = "",
  start_permlink: string = "",
  limit: number = 20,
  observer: string = "",
  signal?: AbortSignal,
  resolve = true
): Promise<Entry[] | null> {
  if (CONFIG.dmcaAccounts.includes(account)) {
    return [];
  }

  const resp = await bridgeV2Call<Entry[] | null>("get_account_posts", {
    sort,
    account,
    start_author,
    start_permlink,
    limit,
    observer,
  }, signal);

  if (Array.isArray(resp)) {
    return resolvePosts(resp, observer, signal, resolve);
  }

  if (resp != null) {
    console.warn(
      `[SDK] get_account_posts returned ${typeof resp} instead of an array for account=${account}, sort=${sort}; treating as no results.`
    );
  }

  return null;
}

/**
 * Validates that an Entry object has required properties with non-null values.
 */
function validateEntry(entry: Entry): Entry {
  const newEntry: Entry = {
    ...entry,
    beneficiaries: Array.isArray(entry.beneficiaries) ? [...entry.beneficiaries] : [],
    blacklists: Array.isArray(entry.blacklists) ? [...entry.blacklists] : [],
    replies: Array.isArray(entry.replies) ? [...entry.replies] : [],
    stats: entry.stats ? { ...entry.stats } : null,
  };

  const requiredStringProps: (keyof Entry)[] = [
    "author",
    "title",
    "body",
    "created",
    "category",
    "permlink",
    "url",
    "updated",
  ];

  for (const prop of requiredStringProps) {
    if (newEntry[prop] == null) {
      (newEntry as any)[prop] = "";
    }
  }

  if (newEntry.author_reputation == null) {
    newEntry.author_reputation = 0;
  }
  if (newEntry.children == null) {
    newEntry.children = 0;
  }
  if (newEntry.depth == null) {
    newEntry.depth = 0;
  }
  if (newEntry.net_rshares == null) {
    newEntry.net_rshares = 0;
  }
  if (newEntry.payout == null) {
    newEntry.payout = 0;
  }
  if (newEntry.percent_hbd == null) {
    newEntry.percent_hbd = 0;
  }

  if (!newEntry.stats) {
    newEntry.stats = {
      flag_weight: 0,
      gray: false,
      hide: false,
      total_votes: 0,
    };
  }

  if (newEntry.author_payout_value == null) {
    newEntry.author_payout_value = "0.000 HBD";
  }
  if (newEntry.curator_payout_value == null) {
    newEntry.curator_payout_value = "0.000 HBD";
  }
  if (newEntry.max_accepted_payout == null) {
    newEntry.max_accepted_payout = "1000000.000 HBD";
  }
  if (newEntry.payout_at == null) {
    newEntry.payout_at = "";
  }
  if (newEntry.pending_payout_value == null) {
    newEntry.pending_payout_value = "0.000 HBD";
  }
  if (newEntry.promoted == null) {
    newEntry.promoted = "0.000 HBD";
  }

  if (newEntry.is_paidout == null) {
    newEntry.is_paidout = false;
  }

  return newEntry;
}

export async function getPost(
  author: string = "",
  permlink: string = "",
  observer: string = "",
  num?: number,
  signal?: AbortSignal
): Promise<Entry | undefined> {
  const entry = await readPost(author, permlink, observer, signal);

  if (entry) {
    const post = await resolvePost(entry, observer, num, signal);
    return filterDmcaEntry(post) as Entry;
  }

  return undefined;
}

export async function getPostHeader(
  author: string = "",
  permlink: string = ""
): Promise<Entry | null> {
  const resp = await bridgeApiCall<Entry | null>("get_post_header", {
    author,
    permlink,
  });
  return resp ? validateEntry(resp) : resp;
}

export async function getDiscussion(
  author: string,
  permlink: string,
  observer?: string
): Promise<Record<string, Entry> | null> {
  const resolvedObserver = observer || author;
  const resp = await bridgeV2Call<Record<string, Entry> | null>("get_discussion", {
    author,
    permlink,
    observer: resolvedObserver,
  });

  if (resp) {
    const validatedResp: Record<string, Entry> = {};
    for (const [key, entry] of Object.entries(resp)) {
      // Filtered as well as validated: a thread is served by .discussion.json
      // and rendered under every post, and a takedown covers a comment the
      // same way it covers the post it hangs under (#1862).
      validatedResp[key] = filterDmcaEntry(
        validateEntry(normalizeEntry(entry, resolvedObserver))
      ) as Entry;
    }
    return validatedResp;
  }
  return resp;
}

export async function getCommunity(
  name: string,
  observer: string | undefined = ""
): Promise<Community | null> {
  return bridgeApiCall<Community | null>("get_community", { name, observer });
}

export async function getCommunities(
  last: string = "",
  limit: number = 100,
  query?: string | null,
  sort: string = "rank",
  observer: string = ""
): Promise<Community[] | null> {
  return bridgeApiCall<Community[] | null>("list_communities", {
    last,
    limit,
    query,
    sort,
    observer,
  });
}

export async function normalizePost(post: unknown): Promise<Entry | null> {
  const resp = await bridgeApiCall<Entry | null>("normalize_post", { post });
  return resp ? validateEntry(resp) : resp;
}

export async function getSubscriptions(account: string): Promise<AccountSubscription[] | null> {
  const resp = await bridgeApiCall<unknown>("list_all_subscriptions", { account });
  return resp == null ? null : normalizeAccountSubscriptions(resp);
}

export async function getSubscribers(community: string): Promise<Subscription[] | null> {
  return bridgeApiCall<Subscription[] | null>("list_subscribers", { community });
}

export async function getRelationshipBetweenAccounts(
  follower: string,
  following: string
): Promise<AccountRelationship | null> {
  return bridgeApiCall<AccountRelationship | null>("get_relationship_between_accounts", [
    follower,
    following,
  ]);
}

export async function getProfiles(
  accounts: string[],
  observer?: string
): Promise<Profile[]> {
  return bridgeApiCall<Profile[]>("get_profiles", { accounts, observer });
}
