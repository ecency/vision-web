import { vi } from "vitest";
import { TextDecoder, TextEncoder } from "util";

// Polyfill for jsdom environment — use defineProperty because jsdom v26
// shadows simple global assignments with its own window descriptors.
Object.defineProperty(globalThis, "TextEncoder", {
  value: TextEncoder,
  writable: true,
  configurable: true
});
Object.defineProperty(globalThis, "TextDecoder", {
  value: TextDecoder,
  writable: true,
  configurable: true
});

// jsdom has no IntersectionObserver. Stub it so components using
// react-in-viewport (DetectBottom, HydrateOnVisible, EntryListItem) don't throw
// in tests; it never fires, so observed elements stay "not in viewport".
if (!("IntersectionObserver" in globalThis)) {
  class IntersectionObserverStub {
    readonly root = null;
    readonly rootMargin = "";
    readonly thresholds = [];
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  }
  Object.defineProperty(globalThis, "IntersectionObserver", {
    value: IntersectionObserverStub,
    writable: true,
    configurable: true
  });
}

// Mock uuid to avoid crypto dependency issues
vi.mock("uuid", () => ({
  v4: vi.fn(() => "test-uuid-1234")
}));

vi.mock("i18next", () => ({
  __esModule: true,
  default: {
    t: vi.fn((key) => key),
    language: "en-US",
    init: vi.fn(),
    changeLanguage: vi.fn(),
    on: vi.fn()
  }
}));

// Shared by the mocked ai query options AND the QueryKeys stand-in below, so specs that
// seed a cache entry use exactly the key the mocked options read. Hoisted because the
// vi.mock factory runs before module-level code.
const { aiQueryKeys, recoveryQueryKeys } = vi.hoisted(() => ({
  aiQueryKeys: {
    prices: () => ["ai", "prices"] as const,
    images: (username?: string) => ["ai", "images", username] as const
  },
  // Same shapes as QueryKeys.accounts.{ownerHistory,lastRecovery,recoveryChainState}.
  recoveryQueryKeys: {
    ownerHistory: (username?: string) => ["accounts", "owner-history", username],
    lastRecovery: (username?: string) => ["accounts", "last-recovery", username],
    recoveryChainState: (username?: string) => ["accounts", "recovery-chain-state", username]
  }
}));

vi.mock("@ecency/sdk", async () => ({
  // The moderation rules are pure functions with no dependencies, and components
  // call them during render, so hand out the real implementations from source
  // (not dist, which is only rebuilt on a labelled release).
  ...(await vi.importActual<Record<string, unknown>>(
    "../../../../packages/sdk/src/modules/moderation"
  )),
  ...(await vi.importActual<Record<string, unknown>>(
    "../../../../packages/sdk/src/modules/posts/utils/cross-post-original"
  )),
  // Same for the vote helpers (entryVoteOf, voteDirection, normalizeEntry):
  // pure, and every vote button reads them during render.
  ...(await vi.importActual<Record<string, unknown>>(
    "../../../../packages/sdk/src/modules/posts/utils/normalize-entry"
  )),
  // Subscription row normaliser: pure, and SubscriptionBtn reads it during render.
  ...(await vi.importActual<Record<string, unknown>>(
    "../../../../packages/sdk/src/modules/communities/types/subscription"
  )),
  // RC classification: pure, and the out-of-RC telemetry reads it on every
  // failed broadcast.
  isResourceCreditsError: (
    await vi.importActual<{ isResourceCreditsError: (error: unknown) => boolean }>(
      "../../../../packages/sdk/src/modules/core/errors/chain-errors"
    )
  ).isResourceCreditsError,
  // Registers a vote the client just cast (SDK holds it over lagging lookups).
  recordOptimisticVote: vi.fn(),
  // One account's vote lookup. Answers "not voted" by default; specs override
  // the queryFn through vi.mocked(getEntryVoteQueryOptions).
  getEntryVoteQueryOptions: vi.fn(
    (author?: string, permlink?: string, voter?: string, enabled = true) => ({
      queryKey: ["posts", "entry-vote", author, permlink, voter],
      queryFn: vi.fn(async () => null),
      enabled: enabled && !!author && !!permlink && !!voter
    })
  ),
  PrivateKey: { fromString: vi.fn(), fromLogin: vi.fn(), from: vi.fn() },
  PublicKey: { fromString: vi.fn(), from: vi.fn() },
  Signature: { from: vi.fn() },
  Transaction: vi.fn(),
  Memo: { encode: vi.fn(), decode: vi.fn() },
  callRPC: vi.fn(),
  callRPCBroadcast: vi.fn(),
  callREST: vi.fn(),
  callWithQuorum: vi.fn(),
  config: { nodes: [], timeout: 1000, address_prefix: "STM" },
  utils: { operations: {}, makeBitMaskFilter: vi.fn() },
  // Keep a SINGLE vi.mock("@ecency/sdk") factory: vitest 4 no longer merges
  // duplicate vi.mock() calls for the same module (the first factory wins), so
  // a second factory's exports (e.g. hiveTxUtils) silently went missing and
  // broke specs that import them transitively.
  ConfigManager: { setQueryClient: vi.fn(), setQueryClientResolver: vi.fn() },
  CONFIG: {
    hiveNodes: [],
    privateApiHost: "https://ecency.com",
    imageHost: "https://images.ecency.com"
  },
  getBookmarksQueryOptions: vi.fn(),
  // The flagged-account list (Ecency mutes + the hiveio blacklist) the entry
  // page and threads read: empty by default, so nothing is collapsed.
  getModeratedAuthorsQueryOptions: vi.fn(() => ({
    queryKey: ["accounts", "moderated-authors"],
    queryFn: vi.fn(async () => []),
    retry: false
  })),
  getAccountFullQueryOptions: vi.fn(() => ({ queryKey: ["account"], queryFn: vi.fn() })),
  useAccountUpdate: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  // The entry page's author profile (bridge get_profiles): none by default.
  getProfilesQueryOptions: vi.fn((accounts: string[]) => ({
    queryKey: ["profiles", ...accounts],
    queryFn: vi.fn(async () => [])
  })),
  // Profile section feeds (page 1 and the cursor archive): empty by default.
  getAccountPostsQueryOptions: vi.fn((...key: unknown[]) => ({
    queryKey: ["account-posts", ...key],
    queryFn: vi.fn(async () => [])
  })),
  getAccountPostsInfiniteQueryOptions: vi.fn((...key: unknown[]) => ({
    queryKey: ["account-posts-infinite", ...key],
    queryFn: vi.fn(async () => []),
    initialPageParam: undefined,
    getNextPageParam: () => undefined
  })),
  // One thread (bridge.get_discussion): none by default.
  getDiscussionQueryOptions: vi.fn((author?: string, permlink?: string) => ({
    queryKey: ["discussion", author, permlink],
    queryFn: vi.fn(async () => null)
  })),
  getBadActorsQueryOptions: vi.fn(() => ({
    queryKey: ["bad-actors"],
    queryFn: vi.fn(async () => new Set<string>())
  })),
  // Ranked tag/community feeds (page 1 and the cursor archive): empty by default.
  getPostsRankedQueryOptions: vi.fn((...key: unknown[]) => ({
    queryKey: ["posts-ranked", ...key],
    queryFn: vi.fn(async () => [])
  })),
  getPostsRankedInfiniteQueryOptions: vi.fn((...key: unknown[]) => ({
    queryKey: ["posts-ranked-infinite", ...key],
    queryFn: vi.fn(async () => []),
    initialPageParam: undefined,
    getNextPageParam: () => undefined
  })),
  getAccountDelegationsQueryOptions: vi.fn((username) => ({
    queryKey: ["assets", "account-delegations", username],
    queryFn: vi.fn()
  })),
  getBoostPlusPricesQueryOptions: vi.fn(() => ({ queryKey: ["boost-prices"], queryFn: vi.fn() })),
  getPointsQueryOptions: vi.fn(() => ({ queryKey: ["points"], queryFn: vi.fn() })),
  // Key shapes match the SDK's QueryKeys.ai.* builders; the mocked query options and the
  // QueryKeys stand-in below share aiQueryKeys so specs seed the same keys the mocked
  // options read (see aiQueryKeys at the top of this factory).
  getAiGeneratePriceQueryOptions: vi.fn(() => ({ queryKey: aiQueryKeys.prices(), queryFn: vi.fn() })),
  getAiImagesQueryOptions: vi.fn((username?: string) => ({
    queryKey: aiQueryKeys.images(username),
    queryFn: vi.fn()
  })),
  useGenerateImage: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  useAddImage: vi.fn(() => ({ mutateAsync: vi.fn(async () => ({})) })),
  getProMembersQueryOptions: vi.fn(() => ({ queryKey: ["accounts", "pro-members"], queryFn: vi.fn() })),
  // Inert stand-ins for two query builders a REAL post card render reaches for
  // (see specs/app/feed-page-ssr-stream). Both are called before their `enabled`
  // flag can decide anything — FeedList spreads getPromotedPostsQuery() into its
  // options on every render, and the card's tag link builds community options
  // for every tag — so leaving them undefined throws. They fetch nothing;
  // promoted rows and community cards have their own specs.
  getCommunityQueryOptions: vi.fn((name?: string) => ({
    queryKey: ["communities", name],
    queryFn: async () => null,
    enabled: false
  })),
  getPromotedPostsQuery: vi.fn(() => ({
    queryKey: ["posts", "promoted"],
    queryFn: async () => [],
    enabled: false
  })),
  getPostTipsQueryOptions: vi.fn((author: string, permlink: string) => ({ queryKey: ["posts", "tips", author, permlink], queryFn: vi.fn() })),
  getTrendingTagsQueryOptions: vi.fn((limit?: number) => ({
    queryKey: ["tags", "trending", limit],
    queryFn: vi.fn(() => []),
    initialPageParam: "",
    getNextPageParam: () => undefined
  })),
  // Real pure impl (no deps) so pro-config's isProMember + its spec behave like production.
  proMembersSet: (members?: string[]) =>
    new Set(
      (Array.isArray(members) ? (members as unknown[]) : [])
        .filter((m): m is string => typeof m === "string")
        .map((m) => m.toLowerCase())
    ),
  // The newsletter ERROR CLASSES are handed out for real (from source, same
  // reason as moderation above): the web wrappers re-export them and dialogs
  // branch on instanceof + .status, which only works when everyone holds the
  // SAME class. The request functions are stubs; newsletter specs give them
  // per-test implementations and assert delegation, while the wire format
  // stays pinned by the SDK's own api.spec.ts.
  ...(await vi.importActual<Record<string, unknown>>(
    "../../../../packages/sdk/src/modules/newsletter/errors"
  )),
  subscribeDigestRequest: vi.fn(),
  getDigestSubscriptionsRequest: vi.fn(),
  leaveDigestRequest: vi.fn(),
  unsubscribeAllDigestsRequest: vi.fn(),
  getNewsletterSenderRequest: vi.fn(),
  getNewsletterIssuesRequest: vi.fn(),
  getNewsletterPostsRequest: vi.fn(),
  previewNewsletterSendRequest: vi.fn(),
  sendNewsletterIssueRequest: vi.fn(),
  getQuestsQueryOptions: vi.fn((username?: string) => ({
    queryKey: ["quests", "status", username],
    queryFn: vi.fn(),
    enabled: !!username
  })),
  getQuestCatalogEntry: vi.fn((tier: string, id: string) =>
    tier === "daily" && id === "post"
      ? { id: "post", tier: "daily", goal: 1, i18nKey: "post", icon: "pencil" }
      : undefined
  ),
  // Real pure impls (no deps) so the composer's short-reply hint behaves like production.
  QUEST_MIN_CONTENT_LENGTH: 25,
  measureQuestContentLength: (body?: string | null) =>
    Array.from((body ?? "").replace(/https?:\/\/\S+/g, "")).length,
  earnsQuestContentCredit: (body?: string | null) =>
    Array.from((body ?? "").replace(/https?:\/\/\S+/g, "")).length > 25,
  // Only the key builders the web app reaches for directly. Pure string arrays, so a
  // partial stand-in is safe; add more branches as consumers need them.
  QueryKeys: {
    quests: { status: (username?: string) => ["quests", "status", username] },
    accounts: {
      full: (username?: string) => ["get-account-full", username],
      mutedUsers: (username?: string) => ["accounts", "muted-users", username],
      ...recoveryQueryKeys
    },
    // Same shape as the SDK builder: the entry page derives a key prefix from it.
    posts: {
      entry: (entryPath: string) => ["posts", "entry", entryPath],
      content: (author: string, permlink?: string) => ["posts", "content", author, permlink],
      normalize: (author: string, permlink?: string) => ["posts", "normalize", author, permlink],
      entryVote: (author?: string, permlink?: string, voter?: string) => [
        "posts",
        "entry-vote",
        author,
        permlink,
        voter
      ]
    },
    ai: aiQueryKeys
  },
  getPostQueryOptions: vi.fn((author: string, permlink?: string) => ({
    queryKey: ["posts", "content", author, permlink],
    queryFn: vi.fn()
  })),
  getSpotlightsQueryOptions: vi.fn(() => ({
    queryKey: ["notifications", "spotlights"],
    queryFn: vi.fn()
  })),
  getBoostPlusAccountPricesQueryOptions: vi.fn(() => ({
    queryKey: ["boost-account"],
    queryFn: vi.fn()
  })),
  getAccountRcQueryOptions: vi.fn((username?: string) => ({
    queryKey: ["resource-credits", "account", username],
    queryFn: vi.fn()
  })),
  getRcStatsQueryOptions: vi.fn(() => ({
    queryKey: ["resource-credits", "stats"],
    queryFn: vi.fn()
  })),
  estimateRcPrecheck: vi.fn(() => ({
    ready: false,
    willLikelyFail: false,
    currentMana: 0,
    maxMana: 0,
    avgCost: 0,
    estimatedCost: 0,
    deficit: 0,
    remaining: 0
  })),
  getRcDelegationPricesQueryOptions: vi.fn(() => ({
    queryKey: ["rc-delegation-prices"],
    queryFn: vi.fn()
  })),
  getRcDelegationActiveQueryOptions: vi.fn(() => ({
    queryKey: ["rc-delegation-active"],
    queryFn: vi.fn()
  })),
  useRcDelegation: vi.fn(() => ({ mutateAsync: vi.fn() })),
  useAiAssist: vi.fn(() => ({ mutateAsync: vi.fn(), isPending: false })),
  buildRcDelegationOp: vi.fn(() => ({})),
  getDeletedEntryQueryOptions: vi.fn((author, permlink) => ({
    queryKey: ["posts", "deleted-entry", `@${author}/${permlink}`],
    queryFn: vi.fn()
  })),
  getEntryActiveVotesQueryOptions: vi.fn((entry) => ({
    queryKey: ["posts", "active-votes", entry?.author, entry?.permlink],
    queryFn: vi.fn()
  })),
  getDynamicPropsQueryOptions: vi.fn(() => ({
    queryKey: ["dynamic-props"],
    queryFn: vi.fn()
  })),
  votingPower: vi.fn(() => 0),
  votingValue: vi.fn(() => 0),
  useBookmarkAdd: vi.fn(),
  useBookmarkDelete: vi.fn(),
  useAccountRevokeKey: vi.fn(() => ({ mutateAsync: vi.fn() })),
  usrActivity: vi.fn(),
  buildProfileMetadata: vi.fn(),
  parseProfileMetadata: vi.fn(),
  canRevokeFromAuthority: vi.fn(() => true),
  buildRevokeKeysOp: vi.fn(() => ({})),
  // hive-tx compat layer re-exports
  broadcastOperations: vi.fn(),
  isWif: vi.fn(() => false),
  sha256: vi.fn(() => new Uint8Array(32)),
  calculateVPMana: vi.fn(() => ({ percentage: 10000, current_mana: 0, max_mana: 0 })),
  calculateRCMana: vi.fn(() => ({ percentage: 10000, current_mana: 0, max_mana: 0 })),
  hiveTxUtils: { operations: {}, makeBitMaskFilter: vi.fn() },
  hiveTxConfig: { nodes: [], timeout: 1000, address_prefix: "STM" },
  dedupeAndSortKeyAuths: vi.fn((...args: any[]) => args[0] || []),
  // Self-serve account recovery: request functions and chain helpers are stubs;
  // their wire format and ops are pinned by the SDK's own specs.
  recoveryStart: vi.fn(),
  recoveryProve: vi.fn(),
  recoveryVerifyCode: vi.fn(),
  recoveryStatus: vi.fn(),
  recoveryComplete: vi.fn(),
  signRecoveryChallenge: vi.fn(),
  buildRecoveryChallengeDigest: vi.fn(() => new Uint8Array(32)),
  broadcastOperationsWithKeys: vi.fn(),
  buildRecoveryRecoverAccountOp: vi.fn(),
  buildRecoveryReplaceKeysOp: vi.fn(),
  buildPostRecoveryCleanupOps: vi.fn(() => []),
  buildChangeRecoveryAccountOp: vi.fn(),
  getOwnerHistoryQueryOptions: vi.fn((username?: string) => ({
    queryKey: recoveryQueryKeys.ownerHistory(username),
    queryFn: vi.fn(async () => [])
  })),
  getLastAccountRecoveryQueryOptions: vi.fn((username?: string) => ({
    queryKey: recoveryQueryKeys.lastRecovery(username),
    queryFn: vi.fn(async () => null)
  })),
  buildGrantPostingPermissionOp: vi.fn(),
  // The search query builder is pure logic with no dependencies, and several
  // components now import it from the SDK rather than from @/utils. Stubbing it
  // would make every spec that parses or builds a query assert against nothing,
  // so hand back the real implementation.
  ...(await import("../../../../packages/sdk/src/modules/search/query-builder"))
}));

vi.mock("@/features/post-renderer", () => ({
  EcencyRenderer: () => null,
  setupPostEnhancements: vi.fn()
}));

// ProBadge fetches the Pro roster with useQuery. It's now embedded in shared
// author labels (ProfilePopover, WavesListItemHeader, NotificationListItem, ...),
// so every container spec that renders those with a plain render() — no
// QueryClientProvider — would otherwise throw "No QueryClient set". Stub it to a
// provider-free no-op here; the badge's real membership behavior is covered by
// its own specs (pro-config + profile-popover-author), which override this mock.
vi.mock("@/features/pro/pro-badge", () => ({
  ProBadge: () => null
}));

vi.mock("@ecency/sdk/wallets", () => ({
  validateKey: vi.fn(),
  validateWif: vi.fn(),
  EXTERNAL_BLOCKCHAINS: [],
  useGetHiveEngineTokensBalances: vi.fn(),
  EcencyWalletCurrency: {
    BTC: "BTC",
    ETH: "ETH",
    BNB: "BNB",
    SOL: "SOL"
  }
}));

vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: vi.fn(() => ({
    activeUser: null,
    username: null,
    account: null,
    isLoading: false,
    isPending: false,
    isError: false,
    isSuccess: false,
    error: null,
    refetch: vi.fn()
  }))
}));

vi.mock("react-tweet", () => ({}));
vi.mock("@/utils", () => ({
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token"),
  ensureValidToken: vi.fn(async () => "mock-token"),
  ensureValidTokenWithin: vi.fn(async () => "mock-token")
}));
