"use client";

import { formatChatBanNotice, getChatBanInfo } from "./chat-ban-notice";
import {
  useMutation,
  useQuery,
  useQueryClient,
  useInfiniteQuery,
  type InfiniteData
} from "@tanstack/react-query";
import { useState } from "react";
import { useDebounce, useUnmount } from "react-use";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { getAccessToken, getRefreshToken } from "@/utils";
import { useGlobalStore } from "@/core/global-store";
import { getUser, renewAccessToken } from "@/utils/user-token";
import Cookies from "js-cookie";
import { ACTIVE_USER_COOKIE_NAME } from "@/consts";
import { chatApiFetch, chatPollInterval, type ChatPollQuery } from "./chat-api-guard";
// Every request here goes through chatSessionFetch, which waits for a pending
// logout/switch session reset (#2023). Keep bare fetch out of this module.
import {
  CHAT_BOOTSTRAP_QUERY_PREFIX,
  chatBootstrapFetch,
  chatSessionFetch,
  chatSessionGeneration,
  chatSessionSettled
} from "./chat-session";
import { ChatAccountInactiveError, ChatSessionChangedError } from "./chat-session-errors";

export { ChatAccountInactiveError, ChatSessionChangedError };

/** Safely parse JSON from a fetch response, falling back to a readable error */
async function safeJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    // Response was HTML error page, plain text, or empty
    throw new Error(
      res.ok
        ? "Invalid response from chat server"
        : `Chat server error (${res.status})`
    );
  }
}

/**
 * Chat API responses are cast rather than parsed, so a shape change upstream
 * reaches the UI unchecked. A channel id that arrives as anything but a string
 * still satisfies a truthiness check and then interpolates into a template
 * literal, producing a request to `/chats/[object Object]`. Narrow it here so a
 * bad payload is caught at the boundary instead of becoming a broken URL.
 */
function asChannelId(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  // Trim before the emptiness test: a whitespace-only id is still truthy and
  // would interpolate into a URL just as badly as a non-string one.
  const channelId = value.trim();
  return channelId.length > 0 ? channelId : null;
}

interface MattermostChannel {
  id: string;
  name: string;
  display_name: string;
  type: string;
  is_favorite?: boolean;
  is_muted?: boolean;
  directUser?: MattermostUser | null;
  /** Group channels only: the other members, for the name and avatars. */
  groupUsers?: MattermostUser[];
  /** Group channels only: the name its owner gave it, if any. */
  group_name?: string;
  /** Group channels only: whether the viewer started it and may rename it. */
  group_owner?: boolean;
  mention_count?: number;
  message_count?: number;
  last_post_at?: number;
  last_viewed_at?: number;
}

interface MattermostChannelSummary {
  id: string;
  name: string;
  display_name: string;
  type: string;
}

/**
 * How long a live ban suppresses focus refetches for. Not "forever": a
 * moderator can lift a ban early, which only changes the answer server-side, so
 * an open page has to look again eventually or it stays dead until reload.
 */
const BANNED_RECHECK_MS = 5 * 60_000;

/**
 * A 403 from bootstrap is a decision, not a fault: it is returned for an
 * account whose chat ban is still live. Retrying it inside one fetch cycle
 * cannot change the answer.
 */
export function isBootstrapBanError(error: unknown) {
  return (error as { status?: number } | null)?.status === 403;
}

/**
 * An errored query is always stale, so without this every focus would re-run
 * the whole bootstrap (token verification plus a subscriptions fetch) for a
 * banned account. Two things still have to get through: the ban expiring, which
 * the response tells us the time of, and a moderator lifting it early, which it
 * cannot. So suppress refetches while the ban is known to be live, resume the
 * moment its expiry passes, and in the meantime look again occasionally.
 */
export function shouldRefetchBootstrapOnFocus(
  error: unknown,
  errorUpdatedAt: number,
  now = Date.now()
) {
  if (!isBootstrapBanError(error)) {
    return true;
  }

  const bannedUntil = (error as { bannedUntil?: number } | null)?.bannedUntil;
  if (typeof bannedUntil === "number" && now >= bannedUntil) {
    return true;
  }

  return now - errorUpdatedAt >= BANNED_RECHECK_MS;
}

// `error: Error` is load-bearing: React Query infers the query's TError from
// this predicate, and widening it to `unknown` propagates out to every consumer
// reading `error.message`.
function isChatSessionGuardError(error: unknown) {
  return error instanceof ChatAccountInactiveError || error instanceof ChatSessionChangedError;
}

export function shouldRetryBootstrap(failureCount: number, error: Error) {
  if (isBootstrapBanError(error) || isChatSessionGuardError(error)) {
    return false;
  }

  // Don't retry on auth errors after refresh attempt fails
  const errorMessage = (error as Error)?.message?.toLowerCase() || "";
  const isAuthError =
    errorMessage.includes("unauthorized") ||
    errorMessage.includes("invalid token") ||
    errorMessage.includes("authentication required");

  if (isAuthError) {
    return false; // Don't retry auth errors
  }

  // Retry other errors (network, server issues) up to 3 times
  return failureCount < 3;
}

export function useMattermostBootstrap(community?: string) {
  const { activeUser } = useActiveAccount();
  const username = activeUser?.username;
  const addUser = useGlobalStore((state) => state.addUser);

  return useQuery({
    queryKey: [...CHAT_BOOTSTRAP_QUERY_PREFIX, username, community],
    enabled: Boolean(username),
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    // Auto-retry when user returns to tab, throttled while a ban is live.
    refetchOnWindowFocus: (query) =>
      shouldRefetchBootstrapOnFocus(query.state.error, query.state.errorUpdatedAt),
    retry: shouldRetryBootstrap,
    retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000), // Exponential backoff
    queryFn: async () => {
      // A query started for this account, then removed by a switch away and
      // back while it waited for the reset, must not set this account's
      // cookie after the newer bootstrap does (#2023).
      const generation = chatSessionGeneration();
      const bootstrapFetch = async (init: RequestInit) => {
        await chatSessionSettled();
        if (chatSessionGeneration() !== generation) {
          throw new ChatSessionChangedError();
        }
        const browserAccount = Cookies.get(ACTIVE_USER_COOKIE_NAME);
        if (browserAccount?.toLowerCase() !== username?.toLowerCase()) {
          throw new ChatAccountInactiveError(browserAccount);
        }
        // A reset aborts it: an answer for this account must not land after
        // the next account's bootstrap (#2087 review).
        return chatBootstrapFetch("/api/mattermost/bootstrap", init);
      };

      let accessToken = getAccessToken(username || "");
      let refreshToken = getRefreshToken(username || "");

      if (!accessToken && !refreshToken) {
        throw new Error("Authentication required");
      }

      // First attempt with existing tokens
      let res = await bootstrapFetch({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          accessToken,
          refreshToken,
          displayName: username,
          community
        })
      });

      // If unauthorized and we have a refresh token, attempt token refresh
      if (res.status === 401 && refreshToken) {
        try {
          console.log("Chat token expired, attempting auto-refresh...");

          // Stores what it renewed, unless the account was removed or logged
          // in again meanwhile.
          const renewedToken = await renewAccessToken(username || "");
          const renewedUser = getUser(username || "");
          if (!renewedToken || !renewedUser) {
            throw new Error("The token could not be renewed");
          }
          addUser(renewedUser);

          console.log("✓ Chat tokens refreshed successfully");

          // Retry bootstrap with refreshed tokens
          res = await bootstrapFetch({
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              username,
              accessToken: renewedToken,
              refreshToken: renewedUser.refreshToken,
              displayName: username,
              community
            })
          });
        } catch (refreshError) {
          // Not a failed refresh: the browser moved to another account or
          // session while it ran. Keep the reason, do not ask for a login.
          if (isChatSessionGuardError(refreshError)) {
            throw refreshError;
          }
          console.error("Failed to refresh tokens:", refreshError);
          throw new Error("Authentication required - please log in again");
        }
      }

      if (!res.ok) {
        // bannedUntil + reason ride along so the ban can expire without a reload and the
        // client can explain it instead of quoting the operator string.
        await throwWithBanContext(res, "Unable to initialize chat");
      }

      const bootstrap = (await safeJson(res)) as {
        ok: boolean;
        userId: string;
        channelId?: unknown;
      };
      // A non-string channel id is treated as absent: the caller already has a
      // branch that reports the channel could not be prepared, which is a far
      // better outcome than navigating somewhere that cannot exist.
      return {
        ...bootstrap,
        channelId: asChannelId(bootstrap.channelId)
      } as { ok: boolean; userId: string; channelId: string | null };
    }
  });
}

export function useMattermostChannels(enabled: boolean) {
  const { activeUser } = useActiveAccount();
  const username = activeUser?.username;

  return useQuery({
    queryKey: ["mattermost-channels", username],
    enabled: enabled && Boolean(username),
    staleTime: 120 * 1000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    // Invalidations re-run this; retrying more than once just piles requests
    // onto an unhealthy backend.
    retry: 1,
    queryFn: async () => {
      const res = await chatApiFetch("/api/mattermost/channels");
      if (!res.ok) {
        const data = await safeJson<{ error?: string }>(res);
        throw new Error(data?.error || "Unable to load channels");
      }
      return (await safeJson(res)) as {
        channels: MattermostChannel[];
        /** Whether the viewer is the chat admin, who creates and manages private channels. */
        canManagePrivateChannels?: boolean;
      };
    }
  });
}

export function useMattermostFavoriteChannel() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ channelId, favorite }: { channelId: string; favorite: boolean }) => {
      const res = await chatSessionFetch(`/api/mattermost/channels/${channelId}/favorite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ favorite })
      });

      if (!res.ok) {
        const data = await safeJson<{ error?: string }>(res);
        throw new Error(data?.error || "Unable to update favorite");
      }

      return (await safeJson(res)) as { ok: boolean };
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["mattermost-channels"],
        exact: false
      });
    }
  });
}

export function useMattermostMuteChannel() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ channelId, mute }: { channelId: string; mute: boolean }) => {
      const res = await chatSessionFetch(`/api/mattermost/channels/${channelId}/mute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mute })
      });

      if (!res.ok) {
        const data = await safeJson<{ error?: string }>(res);
        throw new Error(data?.error || "Unable to update mute state");
      }

      return (await safeJson(res)) as { ok: boolean };
    },
    onSuccess: async () => {
      // Refresh both caches: the channel list (mute state hides/shows the row)
      // and the unread summary. The summary carries `unread_eligible`, which the
      // realtime updater trusts; a mute toggle changes it, so the cached flag
      // must be refetched or the badge would keep using the stale value until the
      // periodic refetch (missing an unread after unmute, or over-counting after
      // mute).
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mattermost-channels"], exact: false }),
        queryClient.invalidateQueries({ queryKey: ["mattermost-unread"], exact: false })
      ]);
    }
  });
}

export function useMattermostLeaveChannel() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (channelId: string) => {
      const res = await chatSessionFetch(`/api/mattermost/channels/${channelId}/leave`, {
        method: "POST"
      });

      if (!res.ok) {
        const data = await safeJson<{ error?: string }>(res).catch(() => null);
        throw new Error(data?.error || `Unable to leave channel (${res.status})`);
      }

      return (await safeJson(res)) as { ok: boolean };
    },
    onSuccess: async () => {
      // Closing a group also marks it read server-side, so the unread summary
      // changes too; refetch both or the badge counts a row that is gone.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mattermost-channels"], exact: false }),
        queryClient.invalidateQueries({ queryKey: ["mattermost-unread"], exact: false })
      ]);
    }
  });
}

export function useMattermostRenameGroup() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ channelId, name }: { channelId: string; name: string }) => {
      const res = await chatSessionFetch(`/api/mattermost/channels/${channelId}/name`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name })
      });

      if (!res.ok) {
        await throwWithBanContext(res, `Unable to rename group (${res.status})`);
      }

      return (await safeJson(res)) as { name: string };
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["mattermost-channels"], exact: false });
    }
  });
}

export function useMattermostJoinChannel() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (channelId: string) => {
      const res = await chatSessionFetch(`/api/mattermost/channels/${channelId}/join`, { method: "POST" });

      if (!res.ok) {
        await throwWithBanContext(res, "Unable to join channel");
      }

      return (await safeJson(res)) as { ok: boolean };
    },
    onSuccess: async (_data, channelId) => {
      // Mark channel as viewed immediately after joining to prevent historical
      // messages from inflating unread counts (mobile parity)
      try {
        const viewRes = await chatSessionFetch(`/api/mattermost/channels/${channelId}/view`, { method: "POST" });
        if (!viewRes.ok) {
          console.warn(`Failed to mark joined channel ${channelId} as viewed (${viewRes.status})`);
        }
      } catch {
        // Non-critical - unread badge will correct on next poll
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mattermost-channels"], exact: false }),
        queryClient.invalidateQueries({ queryKey: ["mattermost-unread"], exact: false }),
        queryClient.invalidateQueries({ queryKey: ["mattermost-posts", channelId], exact: false }),
        queryClient.invalidateQueries({ queryKey: ["mattermost-posts-infinite", channelId], exact: false })
      ]);
    }
  });
}

/**
 * Rethrows a failed response while PRESERVING the ban payload.
 *
 * A plain `new Error(data.error)` drops `bannedUntil`/`reason`, and the ban notice then has
 * nothing to key on: the UI silently falls back to displaying the operator-facing string it
 * exists to replace. The failure is invisible in tests that only exercise the formatter, so keep
 * every ban-capable request going through this.
 *
 * The message of a ban is the notice itself: the server's text names the account and an ISO time,
 * and most callers show an error's message as it is.
 */
async function throwWithBanContext(res: Response, fallback: string): Promise<never> {
  const data = await safeJson<{ error?: string; code?: string; bannedUntil?: number; reason?: string }>(
    res
  ).catch(() => null);
  const details = {
    status: res.status,
    code: data?.code,
    bannedUntil: data?.bannedUntil,
    reason: data?.reason
  };
  const ban = getChatBanInfo(details);
  throw Object.assign(new Error(ban ? formatChatBanNotice(ban) : data?.error || fallback), details);
}

export function useMattermostUserSearch(term: string, enabled: boolean) {
  const query = term.trim();

  return useQuery({
    queryKey: ["mattermost-user-search", query],
    enabled: enabled && query.length >= 2,
    queryFn: async () => {
      const res = await chatSessionFetch(`/api/mattermost/users/search?q=${encodeURIComponent(query)}`);

      if (!res.ok) {
        const data = await safeJson<{ error?: string }>(res);
        throw new Error(data?.error || "Unable to search users");
      }

      return (await safeJson(res)) as { users: MattermostUser[] };
    }
  });
}

// Each channel search can also look communities up on Hive and create their
// channels server-side, so wait for typing to pause (same delay as mobile).
const CHANNEL_SEARCH_DEBOUNCE_MS = 350;

export function useMattermostChannelSearch(term: string, enabled: boolean) {
  const [query, setQuery] = useState(() => term.trim());
  useDebounce(() => setQuery(term.trim()), CHANNEL_SEARCH_DEBOUNCE_MS, [term]);
  // While typing, the last results belong to an older term: hide them and
  // report a search in progress until the new term is sent.
  const pending = enabled && term.trim().length >= 2 && term.trim() !== query;

  const result = useQuery({
    queryKey: ["mattermost-channel-search", query],
    enabled: enabled && query.length >= 2,
    queryFn: async () => {
      const res = await chatSessionFetch(`/api/mattermost/channels/search`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ term: query })
      });

      if (!res.ok) {
        const data = await safeJson<{ error?: string }>(res);
        throw new Error(data?.error || "Unable to search channels");
      }

      return (await safeJson(res)) as { channels: MattermostChannelSummary[] };
    }
  });

  return {
    data: pending ? undefined : result.data,
    isFetching: pending || result.isFetching,
    error: pending ? null : result.error
  };
}

export function useMattermostMessageSearch(term: string, enabled: boolean) {
  const query = term.trim();

  return useQuery({
    queryKey: ["mattermost-message-search", query],
    enabled: enabled && query.length >= 2,
    queryFn: async () => {
      const res = await chatSessionFetch(`/api/mattermost/search/posts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ term: query })
      });

      if (!res.ok) {
        const data = await safeJson<{ error?: string }>(res);
        throw new Error(data?.error || "Unable to search messages");
      }

      return (await safeJson(res)) as MattermostPostSearchResponse;
    }
  });
}

export function useMattermostUnread(enabled: boolean) {
  const { activeUser } = useActiveAccount();
  const username = activeUser?.username;

  return useQuery({
    queryKey: ["mattermost-unread", username],
    enabled: enabled && Boolean(username),
    // Mounted in the navbar on every page: back off while the endpoint is
    // failing so open tabs don't keep a struggling backend under load.
    refetchInterval: (query) => chatPollInterval(60000, query),
    refetchOnWindowFocus: false,
    staleTime: 60000,
    // No retry: the next poll cycle is the retry.
    retry: false,
    queryFn: async () => {
      const res = await chatApiFetch("/api/mattermost/channels/unreads");

      if (res.status === 401) {
        return {
          channels: [],
          totalMentions: 0,
          totalDMs: 0,
          totalThreads: 0,
          totalUnread: 0,
          truncated: false
        } satisfies MattermostUnreadSummary;
      }

      if (!res.ok) {
        const data = await safeJson<{ error?: string }>(res);
        throw new Error(data?.error || "Unable to load unread counts");
      }

      return (await safeJson(res)) as MattermostUnreadSummary;
    }
  });
}

export function useMattermostMarkChannelViewed(options?: { skipPosts?: boolean }) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (channelId: string) => {
      const res = await chatSessionFetch(`/api/mattermost/channels/${channelId}/view`, { method: "POST" });

      if (!res.ok) {
        const data = await safeJson<{ error?: string }>(res);
        throw new Error(data?.error || "Unable to mark channel as read");
      }

      return (await safeJson(res)) as { ok: boolean };
    },
    onSuccess: async (_data, channelId) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mattermost-unread"], exact: false }),
        queryClient.invalidateQueries({ queryKey: ["mattermost-channels"], exact: false }),
        // Everything up to this moment counts as read now, also a message that has not come here yet.
        ...(options?.skipPosts
          ? []
          : [
              queryClient.invalidateQueries({ queryKey: ["mattermost-posts", channelId], exact: false }),
              queryClient.invalidateQueries({ queryKey: ["mattermost-posts-infinite", channelId], exact: false })
            ])
      ]);
    }
  });
}

export interface MattermostUser {
  id: string;
  username: string;
  first_name?: string;
  last_name?: string;
  nickname?: string;
  last_picture_update?: number;
}

export interface MattermostPostsResponse {
  posts: MattermostPost[];
  users: Record<string, MattermostUser>;
  channel?: MattermostChannelSummary;
  member?: {
    user_id?: string;
    last_viewed_at?: number;
    mention_count?: number;
    msg_count?: number;
  };
  community?: string | null;
  canModerate?: boolean;
  /** Whether the viewer may use @here, @channel, @all and @everyone here. */
  canMentionEveryone?: boolean;
  hasMore?: boolean;
  memberCount?: number;
  onlineUserIds?: string[];
  /** When this page came from the server. Live messages are added to it later. */
  readAt?: number;
}

export interface MattermostReaction {
  user_id: string;
  post_id: string;
  emoji_name: string;
  create_at?: number;
}

export interface MattermostUnreadChannel {
  channelId: string;
  type: string;
  mention_count: number;
  message_count: number;
  thread_unread: number;
  // Whether the channel may contribute to the unread badge. The unreads route
  // sets this to false for muted and never-viewed channels (which it keeps out
  // of the badge); the realtime updater must not grow the badge for them.
  // Optional so cached responses from an older route are treated as eligible.
  unread_eligible?: boolean;
}

export interface MattermostUnreadSummary {
  channels: MattermostUnreadChannel[];
  totalMentions: number;
  totalDMs: number;
  totalThreads: number;
  totalUnread: number;
  truncated?: boolean;
}

export interface MattermostPostSearchResponse {
  posts: MattermostPost[];
}

export function useMattermostPosts(
  channelId: string | undefined,
  options?: { includeOnline?: boolean }
) {
  return useQuery({
    queryKey: ["mattermost-posts", channelId],
    enabled: Boolean(channelId),
    queryFn: async () => {
      const includeOnline = options?.includeOnline ? "include_online=1" : "";
      const url = includeOnline
        ? `/api/mattermost/channels/${channelId}/posts?${includeOnline}`
        : `/api/mattermost/channels/${channelId}/posts`;
      const res = await chatSessionFetch(url);
      if (!res.ok) {
        const data = await safeJson<{ error?: string }>(res);
        throw new Error(data?.error || "Unable to load messages");
      }

      return (await safeJson(res)) as MattermostPostsResponse;
    }
  });
}

/** The viewer is not in the channel, and asking again changes nothing. */
export const isMembershipError = (error: unknown) =>
  /unauthorized|forbidden|\b(401|403|404)\b|no channel member/i.test((error as Error | null)?.message ?? "");

/** What the posts route answers with unless it is asked for more, and the most the server gives. */
const PAGE_SIZE = 40;
const MAX_PAGE_SIZE = 200;

let lastMoment = 0;
/** The time, but always later than the one before: a clock can say the same twice, and go back. */
export const nextMoment = () => (lastMoment = Math.max(Date.now(), lastMoment + 1));

export function useMattermostPostsInfinite(
  channelId: string | undefined,
  options?: {
    /** The moment the websocket came up, undefined while it is down. */
    connectedAt?: number;
    /** While new messages come in by themselves. */
    refetchInterval?: number | false;
    includeOnline?: boolean;
  }
) {
  const queryClient = useQueryClient();
  const queryKey = ["mattermost-posts-infinite", channelId];

  const isReadSince = (time?: number, data?: InfiniteData<MattermostPostsResponse>) =>
    time !== undefined && (data?.pages[0]?.readAt ?? 0) >= time;
  // Live messages only come in while a channel is open, so what an earlier visit left has gaps.
  const [openedAt] = useState(nextMoment);
  // It is shown while the messages are read again. With one page that is one request, however far they had scrolled.
  useUnmount(() => {
    // An older page that is still under way would bring the others back.
    void queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData<InfiniteData<MattermostPostsResponse>>(
      queryKey,
      (data) => data && { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) }
    );
  });

  const query = useInfiniteQuery({
    queryKey,
    enabled: Boolean(channelId),
    refetchOnMount: "always",
    // Polling fallback until a read has worked with the websocket up: back off while failing.
    refetchInterval: (query: ChatPollQuery & { state: { data?: InfiniteData<MattermostPostsResponse> } }) => {
      const base = isReadSince(options?.connectedAt, query.state.data) ? options?.refetchInterval : 60000;
      return base ? chatPollInterval(base, query) : false;
    },
    queryFn: async ({ pageParam }) => {
      const readAt = nextMoment();
      const params = new URLSearchParams();
      if (pageParam) params.set("before", pageParam);
      // With the live messages it can hold more than a page. A read that brought fewer would take away the oldest.
      const data = queryClient.getQueryData<InfiniteData<MattermostPostsResponse>>(queryKey);
      const held = isReadSince(openedAt, data) ? data!.pages[0].posts.length : 0;
      if (!pageParam && held > PAGE_SIZE) params.set("per_page", String(Math.min(held, MAX_PAGE_SIZE)));
      if (options?.includeOnline) params.set("include_online", "1");
      const url = `/api/mattermost/channels/${channelId}/posts${String(params) && `?${params}`}`;

      const res = await chatApiFetch(url);
      if (!res.ok) {
        const data = await safeJson<{ error?: string }>(res);
        throw new Error(data?.error || "Unable to load messages");
      }

      return { ...((await safeJson(res)) as MattermostPostsResponse), readAt };
    },
    getNextPageParam: (lastPage) => {
      // Return the oldest post ID if there are more messages
      if (lastPage.hasMore && lastPage.posts.length > 0) {
        return lastPage.posts[0].id;
      }
      return undefined;
    },
    initialPageParam: undefined as string | undefined
  });

  return {
    ...query,
    isReadInThisVisit: isReadSince(openedAt, query.data),
    /** Nothing is missing, and new messages come in by themselves. */
    isLive: isReadSince(options?.connectedAt, query.data)
  };
}

export function useMattermostPostsAround(
  channelId: string | undefined,
  postId: string | undefined,
  enabled: boolean = true
) {
  return useQuery({
    queryKey: ["mattermost-posts-around", channelId, postId],
    enabled: enabled && Boolean(channelId) && Boolean(postId),
    staleTime: 60000, // Cache for 1 minute
    retry: 1,
    queryFn: async () => {
      const res = await chatSessionFetch(
        `/api/mattermost/channels/${channelId}/posts?around=${postId}`
      );

      if (!res.ok) {
        const data = await safeJson<{ error?: string }>(res).catch(() => null);
        throw new Error(data?.error || "Unable to load messages");
      }

      return (await safeJson(res)) as MattermostPostsResponse;
    }
  });
}

export function useMattermostThread(
  channelId: string | undefined,
  rootId: string | undefined,
  enabled: boolean = true
) {
  return useQuery({
    queryKey: ["mattermost-thread", channelId, rootId],
    enabled: enabled && Boolean(channelId) && Boolean(rootId),
    staleTime: 30000,
    retry: 1,
    queryFn: async () => {
      const res = await chatSessionFetch(
        `/api/mattermost/channels/${channelId}/posts?thread=${rootId}`
      );

      if (!res.ok) {
        const data = await safeJson<{ error?: string }>(res).catch(() => null);
        throw new Error(data?.error || "Unable to load thread");
      }

      return (await safeJson(res)) as MattermostPostsResponse;
    }
  });
}

export function useMattermostDeletePost(channelId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (postId: string) => {
      const res = await chatSessionFetch(`/api/mattermost/channels/${channelId}/posts/${postId}`, {
        method: "DELETE"
      });

      if (!res.ok) {
        const data = await safeJson<{ error?: string }>(res);
        throw new Error(data?.error || "Unable to delete message");
      }

      return (await safeJson(res)) as { ok: boolean };
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mattermost-posts", channelId], exact: false }),
        queryClient.invalidateQueries({ queryKey: ["mattermost-posts-infinite", channelId], exact: false })
      ]);
    }
  });
}

export function useMattermostSendMessage(channelId: string | undefined, options?: { skipInvalidation?: boolean }) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
        message,
        rootId,
        props,
        pendingPostId,
        signal
      }: {
        message: string;
        rootId?: string | null;
        props?: MattermostPostProps;
        pendingPostId?: string;
        signal?: AbortSignal;
      }) => {
      const res = await chatSessionFetch(`/api/mattermost/channels/${channelId}/posts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, rootId, props, pendingPostId }),
        signal
      });

      if (!res.ok) {
        await throwWithBanContext(res, `Unable to send message (${res.status})`);
      }

      return (await safeJson(res)) as { post: MattermostPost };
    },
    onSuccess: () => {
      // Skip invalidation when WebSocket is active - it handles updates via "posted" event
      // This prevents redundant fetches and improves performance
      if (!options?.skipInvalidation) {
        queryClient.invalidateQueries({ queryKey: ["mattermost-posts", channelId], exact: false });
        queryClient.invalidateQueries({ queryKey: ["mattermost-posts-infinite", channelId], exact: false });
      }
    }
  });
}

export function useMattermostDirectChannel() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (username: string) => {
      const res = await chatSessionFetch(`/api/mattermost/direct`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username })
      });

      if (!res.ok) {
        await throwWithBanContext(res, "Unable to start direct message");
      }

      const direct = (await safeJson(res)) as { channelId?: unknown };
      const channelId = asChannelId(direct.channelId);
      if (!channelId) {
        throw new Error("Unable to start direct message");
      }
      return { channelId };
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["mattermost-channels"], exact: false });
    }
  });
}

export interface MattermostPostProps {
  username?: string;
  override_username?: string;
  addedUserId?: string;
  addedUsername?: string;
  from_webhook?: boolean;
  parent_id?: string;
  parent_username?: string;
  parent_message?: string;
  [key: string]: any;
}

export interface MattermostPost {
  id: string;
  user_id: string;
  // Mattermost returns this on every post. Channel-scoped fetches already know
  // the channel so they ignore it, but message search spans channels and needs
  // it to attribute each result.
  channel_id: string;
  message: string;
  create_at: number;
  edit_at?: number;
  type?: string;
  root_id?: string | null;
  pending_post_id?: string;
  is_pinned?: boolean;
  metadata?: {
    reactions?: MattermostReaction[];
  };
  props?: MattermostPostProps;
}

export function useMattermostGroupChannel() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (usernames: string[]) => {
      const res = await chatSessionFetch(`/api/mattermost/group`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ usernames })
      });

      if (!res.ok) {
        await throwWithBanContext(res, "Unable to start group conversation");
      }

      const group = (await safeJson(res)) as { channelId?: unknown };
      const channelId = asChannelId(group.channelId);
      if (!channelId) {
        throw new Error("Unable to start group conversation");
      }
      return { channelId };
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["mattermost-channels"], exact: false });
    }
  });
}

async function privateChannelRequest<T>(path: string, init: RequestInit, fallbackError: string) {
  const res = await chatSessionFetch(`/api/mattermost/admin/private-channels${path}`, {
    ...init,
    headers: { "Content-Type": "application/json" }
  });
  if (!res.ok) {
    const data = await safeJson<{ error?: string }>(res).catch(() => null);
    throw new Error(data?.error || `${fallbackError} (${res.status})`);
  }
  return (await safeJson(res)) as T;
}

/** Private channels: created and managed by the chat admin only. */
export function useMattermostCreatePrivateChannel() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ name, usernames }: { name: string; usernames: string[] }) => {
      const data = await privateChannelRequest<{ channelId?: unknown; incomplete?: boolean }>(
        "",
        { method: "POST", body: JSON.stringify({ name, usernames }) },
        "Unable to create the channel"
      );
      const channelId = asChannelId(data.channelId);
      if (!channelId) {
        throw new Error("Unable to create the channel");
      }
      return { channelId, incomplete: Boolean(data.incomplete) };
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["mattermost-channels"], exact: false });
    }
  });
}

export interface PrivateChannelDetails {
  channel: { id: string; display_name: string };
  members: Array<{ id: string; username: string }>;
}

export function useMattermostPrivateChannel(channelId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["mattermost-private-channel", channelId],
    enabled: enabled && Boolean(channelId),
    queryFn: () =>
      privateChannelRequest<PrivateChannelDetails>(
        `/${encodeURIComponent(channelId)}`,
        { method: "GET" },
        "Unable to load the channel"
      )
  });
}

type PrivateChannelChange =
  | { kind: "rename"; name: string }
  | { kind: "add"; usernames: string[] }
  | { kind: "remove"; username: string };

export function useMattermostManagePrivateChannel(channelId: string) {
  const queryClient = useQueryClient();
  const channelPath = `/${encodeURIComponent(channelId)}`;

  return useMutation({
    mutationFn: (change: PrivateChannelChange) => {
      switch (change.kind) {
        case "rename":
          return privateChannelRequest(
            channelPath,
            { method: "PUT", body: JSON.stringify({ name: change.name }) },
            "Unable to rename the channel"
          );
        case "add":
          return privateChannelRequest(
            `${channelPath}/members`,
            { method: "POST", body: JSON.stringify({ usernames: change.usernames }) },
            "Unable to add people"
          );
        case "remove":
          return privateChannelRequest(
            `${channelPath}/members`,
            { method: "DELETE", body: JSON.stringify({ username: change.username }) },
            "Unable to remove this person"
          );
      }
    },
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mattermost-private-channel", channelId] }),
        queryClient.invalidateQueries({ queryKey: ["mattermost-channels"], exact: false })
      ]);
    }
  });
}

/**
 * Public records for user ids the client has no record for yet, such as a
 * reactor whose reaction arrived over the websocket. `ids` should be sorted so
 * the same set shares one cache entry.
 */
export function useMattermostUsersByIds(ids: string[]) {
  return useQuery({
    queryKey: ["mattermost-users-by-ids", ids],
    enabled: ids.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const res = await chatSessionFetch(`/api/mattermost/users/ids`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: ids.slice(0, 200) })
      });

      if (!res.ok) {
        const data = await safeJson<{ error?: string }>(res);
        throw new Error(data?.error || "Unable to load users");
      }

      const data = (await safeJson(res)) as { users?: MattermostUser[] };
      return data.users ?? [];
    }
  });
}

export function useMattermostReactToPost(channelId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      postId,
      emoji,
      add
    }: {
      postId: string;
      emoji: string;
      add: boolean;
    }) => {
      const res = await chatSessionFetch(`/api/mattermost/channels/${channelId}/posts/${postId}/reactions`, {
        method: add ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emoji })
      });

      if (!res.ok) {
        await throwWithBanContext(res, "Unable to update reaction");
      }

      return (await safeJson(res)) as { ok: boolean };
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mattermost-posts", channelId], exact: false }),
        queryClient.invalidateQueries({ queryKey: ["mattermost-posts-infinite", channelId], exact: false })
      ]);
    }
  });
}

export function useMattermostUpdatePost(channelId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ postId, message }: { postId: string; message: string }) => {
      const res = await chatSessionFetch(`/api/mattermost/channels/${channelId}/posts/${postId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message })
      });

      if (!res.ok) {
        await throwWithBanContext(res, "Unable to update message");
      }

      return (await safeJson(res)) as { post: MattermostPost };
    },
    onSuccess: () => {
      // Don't await - WebSocket handles real-time updates, this is just a fallback
      // Prevents mutation from staying in pending state while queries invalidate
      queryClient.invalidateQueries({ queryKey: ["mattermost-posts", channelId], exact: false });
      queryClient.invalidateQueries({ queryKey: ["mattermost-posts-infinite", channelId], exact: false });
    }
  });
}

export function useMattermostPinnedPosts(channelId: string | undefined) {
  return useQuery({
    queryKey: ["mattermost-pinned-posts", channelId],
    enabled: Boolean(channelId),
    staleTime: 30000, // 30 seconds
    queryFn: async () => {
      const res = await chatSessionFetch(`/api/mattermost/channels/${channelId}/pinned`);
      if (!res.ok) {
        const data = await safeJson<{ error?: string }>(res);
        throw new Error(data?.error || "Unable to load pinned messages");
      }
      return (await safeJson(res)) as { posts: MattermostPost[]; users: Record<string, MattermostUser> };
    }
  });
}

export function useMattermostPinPost(channelId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (postId: string) => {
      const res = await chatSessionFetch(`/api/mattermost/channels/${channelId}/posts/${postId}/pin`, {
        method: "POST"
      });
      if (!res.ok) {
        await throwWithBanContext(res, "Unable to pin message");
      }
      return (await safeJson(res)) as { ok: boolean };
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mattermost-pinned-posts", channelId], exact: false }),
        queryClient.invalidateQueries({ queryKey: ["mattermost-posts", channelId], exact: false }),
        queryClient.invalidateQueries({ queryKey: ["mattermost-posts-infinite", channelId], exact: false })
      ]);
    }
  });
}

export function useMattermostUnpinPost(channelId: string | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (postId: string) => {
      const res = await chatSessionFetch(`/api/mattermost/channels/${channelId}/posts/${postId}/pin`, {
        method: "DELETE"
      });
      if (!res.ok) {
        await throwWithBanContext(res, "Unable to unpin message");
      }
      return (await safeJson(res)) as { ok: boolean };
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["mattermost-pinned-posts", channelId], exact: false }),
        queryClient.invalidateQueries({ queryKey: ["mattermost-posts", channelId], exact: false }),
        queryClient.invalidateQueries({ queryKey: ["mattermost-posts-infinite", channelId], exact: false })
      ]);
    }
  });
}

export type DmPrivacyLevel = "all" | "followers" | "none";

export function useDmPrivacyQuery() {
  const { activeUser } = useActiveAccount();

  return useQuery({
    queryKey: ["mattermost", "dm-privacy"],
    enabled: Boolean(activeUser),
    queryFn: async () => {
      const res = await chatSessionFetch("/api/mattermost/me/dm-privacy");
      if (!res.ok) {
        const data = await safeJson<{ error?: string }>(res);
        throw new Error(data?.error || "Failed to fetch DM privacy");
      }
      const data = await safeJson<{ privacy: DmPrivacyLevel }>(res);
      return data.privacy;
    },
    staleTime: 1000 * 60 * 5 // 5 minutes
  });
}

export function useUpdateDmPrivacy() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (privacy: DmPrivacyLevel) => {
      const res = await chatSessionFetch("/api/mattermost/me/dm-privacy", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privacy })
      });

      if (!res.ok) {
        const data = await safeJson<{ error?: string }>(res);
        throw new Error(data?.error || "Failed to update DM privacy");
      }

      return await safeJson<{ ok: boolean }>(res);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["mattermost", "dm-privacy"], exact: false });
    }
  });
}
