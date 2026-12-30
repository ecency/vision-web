# Changelog

## 2.12.11

### Patch Changes

- Fixes in the packages: text of posts, wallet, accounts, lists and search (#2331)

## 2.12.10

### Patch Changes

- fix: signing works where it stopped, says what happened, and asks again after a wrong key (#2329)

## 2.12.9

### Patch Changes

- fix: what is shown after an action is what the chain has, and an unread number is not shown as zero (#2328)

## 2.12.8

### Patch Changes

- Drafts, curation desk, key changes, communities of a profile and package updates (#2327)

## 2.12.7

### Patch Changes

- Money forms, balances after an operation, and links to video players that are gone (#2324)

## 2.12.6

### Patch Changes

- update dmca (#2325)

## 2.12.5

### Patch Changes

- Lists, posts, chat and forms: 21 fixes (#2306)

## 2.12.4

### Patch Changes

- Fix wallet amounts, repeated payments and account settings (#2299)

## 2.12.3

### Patch Changes

- Content, account and chat: check values where they are used (#2293)

## 2.12.2

### Patch Changes

- Market order forms, wallet signup signature and helper cleanups (#2289)

## 2.12.1

### Patch Changes

- fix(sdk): preserve moderation list membership by source during partial outages (#2284)

## 2.12.0

### Minor Changes

- Year recap: profile and community Recap tabs, chapters and story, share cards (#2275)

## 2.11.1

### Patch Changes

- Remove the fiat value of Ecency Points (web, SDK, self-hosted tipping) (#2261)

## 2.11.0

### Minor Changes

- Collapse comments from accounts on the Ecency mute list and the hiveio blacklist (#2255)

## 2.10.0

### Minor Changes

- Retry and report lost points activity (#2225)

## 2.9.9

### Patch Changes

- Fewer Hive reads per post render, no fallback into throttled nodes (#2204)

## 2.9.8

### Patch Changes

- render-helper card image (#2195) and HP delegations refresh (#2198) (#2200)

## 2.9.7

### Patch Changes

- fix(sdk): send the upload token in an Authorization header, not the URL (#2184)

## 2.9.6

### Patch Changes

- fix(sdk): proxy upstream failures do not open its breaker; widen the node pools; normalise subscription rows (#2150)

## 2.9.5

### Patch Changes

- fix(sdk): upstream rate limiting behind the SSR proxy does not open its breaker (#2147)

## 2.9.4

### Patch Changes

- Feed cards without the markdown renderer; broadcast and wallet fixes (#2133)

## 2.9.3

### Patch Changes

- Tel and web+ links, deck reply refusal, draft editor account switch, related footer refill for degraded post pages (#2110)

## 2.9.2

### Patch Changes

- Reply drafts and decline payout follow-ups, autosave account switch, notification ids, fallback href schemes (#2106)

## 2.9.1

### Patch Changes

- Bug batch: render-helper embed policy and entities, Safari 12 matchAll, dead Tailwind colours, app image URLs (#2096)

- [#2096](https://github.com/ecency/vision-web/pull/2096) [`0d2a824`](https://github.com/ecency/vision-web/commit/0d2a824cf2e26ec945515a25336ecc42e5d9fd4b) Thanks [@feruzm](https://github.com/feruzm)! - `SearchQuery` parses `author:`, `type:`, `category:` and `tag:` tokens with an exec loop instead of `String.prototype.matchAll`, which is missing on Safari 12 and threw there (#1701).

## 2.9.0

### Minor Changes

- [#2087](https://github.com/ecency/vision-web/pull/2087) [`9355f85`](https://github.com/ecency/vision-web/commit/9355f850c7705f0dbb87d9b46448eb95ea716b97) Thanks [@feruzm](https://github.com/feruzm)! - `getNotificationsInfiniteQueryOptions` throws on a non-OK response, on a body that is not JSON and on a body that is not a list, instead of resolving an empty page, so consumers reach their error state and retry. A thrown non-OK error carries `status`, and the options' `retry` does not retry a 4xx (an expired or revoked code) other than a 408 timeout or a 429 rate limit; those, a 5xx and a network failure keep React Query's default 3 retries. `getNextPageParam` returns `undefined` after an empty page (it returned `""`, which React Query reads as "has a next page"), so `hasNextPage` turns false and an account with no notifications gets the empty-list state.

  Migration: the query can now reject where it resolved `[]` before. A consumer that read an empty page as "no notifications" should show its error state (and a retry) on a rejection.

- [#2087](https://github.com/ecency/vision-web/pull/2087) [`f136b90`](https://github.com/ecency/vision-web/commit/f136b90631f12b6235e0c4b3808ea421172c4ad9) Thanks [@feruzm](https://github.com/feruzm)! - `verifyPostOnAlternateNode` (and so `getPostQueryOptions`) no longer turns a failed double-check into "not found". When the first node answers `null` and the other nodes are asked, it resolves the post if a node has it, `null` only when another node actually answered (null, or an `Assert Exception:` such as "does not exist" or "invalid account char"), and throws the last node error (the quorum error as its `cause`) when every other node failed (transport error, rate limit, timeout, a node without the API). A `null` from the node that answered the first call does not count, since a lagging node answers `null` again. `callWithQuorum` no longer lets a `null` from one node hide a real result from a later node; when every node answers `null` it still rejects, as before.

  New, all optional: `callWithQuorum` takes a fifth argument, `onNodeSettled`, that reports each node's answer or error (`QuorumNodeOutcome` type); `callRPCWithFallback` takes `onAnswer` in its options, told which node produced the result; `bridgeV2Call` takes it as a fourth argument; `verifyPostOnAlternateNode` takes the answering node as a fourth argument.

  Migration: `verifyPostOnAlternateNode` and `getPostQueryOptions` can now reject where they resolved `null` before. A caller that treated `null` as "post does not exist" should treat a rejection as "lookup failed, try again", not as a 404.

### Patch Changes

- Bug batch: post lookup failover, RC delegation limits, notifications errors, chat session per account (#2087)

- [#2087](https://github.com/ecency/vision-web/pull/2087) [`7002802`](https://github.com/ecency/vision-web/commit/700280290b4a432b69c3b466869a3e45568fccda) Thanks [@feruzm](https://github.com/feruzm)! - `buildDelegateRcOp` (and so `useDelegateRc`) trims each delegatee and drops empty names, so `"a,b,"` delegates to `a` and `b` instead of also sending an empty name, matching what the web delegate form counts. A list with no name left throws the missing parameters error. After the broadcast, `useDelegateRc` refreshes the account and RC queries of each delegatee in the list, where it used one key built from the raw list string.

- [#2087](https://github.com/ecency/vision-web/pull/2087) [`b527223`](https://github.com/ecency/vision-web/commit/b527223762f916705e97092e458b60ce6af16d3a) Thanks [@feruzm](https://github.com/feruzm)! - `useDelegateRc` asks for posting authority instead of active. `delegate_rc` is a custom_json signed through `required_posting_auths`, and since HF28's strict authority checks an active key can not sign it, so key logins were signing with the wrong key.

- [#2087](https://github.com/ecency/vision-web/pull/2087) [`857cec7`](https://github.com/ecency/vision-web/commit/857cec782a47ff5998e0d01d81376767bc17f4c6) Thanks [@feruzm](https://github.com/feruzm)! - `proMembersSet` no longer throws on a malformed Pro roster: a body that is not an array gives an empty set, and entries that are not strings are skipped.

## 2.8.2

### Patch Changes

- Bug batch: plurals, Serbian locale, post renderer re-enhancement, editor preview video, copy fixes (#2086)

- [#2086](https://github.com/ecency/vision-web/pull/2086) [`693add3`](https://github.com/ecency/vision-web/commit/693add39c0d8bad1dbe87267df78a6f5cfefb1ae) Thanks [@feruzm](https://github.com/feruzm)! - `useWalletOperation` refetches the pending savings withdrawals (`QueryKeys.wallet.savingsWithdraw`) after a successful savings withdrawal, so a list of them shows the new one without a reload. `getSavingsWithdrawFromQueryOptions` builds its key from `QueryKeys`.

## 2.8.1

### Patch Changes

- Wallet: send BTC from MetaMask's native Bitcoin wallet (#2079)

## 2.8.0

### Minor Changes

- Identify posts by author/permlink; delegate RC from the signer's balance (#2072)

- [#2072](https://github.com/ecency/vision-web/pull/2072) [`877b47d`](https://github.com/ecency/vision-web/commit/877b47d839f8037affe6859f03e10a699053c725) Thanks [@feruzm](https://github.com/feruzm)! - Posts are identified by author/permlink. Hive API nodes no longer return `post_id` from bridge reads (v1 and v2), and the value was never comparable across nodes. The waves helpers compared `post_id` to drop a thread's container, so with `post_id` missing on both sides they dropped every wave. New helper `entryKey(entry)` returns `author/permlink`.

  **Migration:** `Entry.id` is now typed `string` and `post_id` is optional. Wave entries from `normalizeWaveEntryFromApi`, `mapThreadItemsToWaveEntries` and `getWavesByHostQueryOptions` carry `id: entryKey(entry)`, including their `container` and `parent`, instead of a numeric `post_id`. Entries from other reads do not set `id`. To key, dedupe or compare posts, use `entryKey(entry)`, never `post_id`.

## 2.7.0

### Minor Changes

- fix: vote counts keep removed votes, v2 vote fixtures, SDK peers docs, and small fixes (#2071)

- [#2071](https://github.com/ecency/vision-web/pull/2071) [`4defe02`](https://github.com/ecency/vision-web/commit/4defe023fe03b2c6812782f5aa0887a5a4184f63) Thanks [@feruzm](https://github.com/feruzm)! - A removed vote now stays a `{ rshares, percent: 0 }` row in `normalizeEntry`, `entryVoteOf`, the vote lookup and the optimistic unvote, so the optimistic `stats.total_votes` stays unchanged on an unvote and on a revote or flag over a removed vote, as hivemind counts it. New helper `isRemovedVote`.

  **Migration:** `observer_vote` and `entryVoteOf` no longer return `null` after an unvote. `null` now means the account never voted, and a row with `percent: 0` means it voted and then removed the vote. To test whether an account has voted, use `isCastVote(vote)` (or `voteDirection(vote)`), not a null check: `if (entry.observer_vote)` treats a removed vote as cast.

### Patch Changes

- [#2071](https://github.com/ecency/vision-web/pull/2071) [`ba1b99c`](https://github.com/ecency/vision-web/commit/ba1b99c1c544c0d1dfbabe40df3ddc9d0da30ff2) Thanks [@feruzm](https://github.com/feruzm)! - README: install `@tanstack/react-query` and `react` with the SDK for the `.` and `./wallets` entries; `@ecency/sdk/hive` works without them.

## 2.6.0

### Minor Changes

- SDK: add @ecency/sdk/wallets entry and make @ecency/wallets a shim (#2063)

## 2.5.0

### Minor Changes

- SDK: vote-free bridge v2 post reads with per-node fallback (#2059)

## 2.4.30

### Patch Changes

- Self-serve account recovery page (#2045)

## 2.4.29

### Patch Changes

- Offer other sign options when an extension login's extension is unavailable (#2032)

## 2.4.28

### Patch Changes

- Stop lists paging forever when everything loaded is hidden (muted profiles) (#1966)

## 2.4.27

### Patch Changes

- Curation desk: show 24h curated count per curator in the team hand-off (#1964)

## 2.4.26

### Patch Changes

- Listen player: speeds up to 2.5x, and generation progress (#1959)

## 2.4.25

### Patch Changes

- Listen: natural-voice audio player unlocked with Points, remove Web Speech TTS (#1956)

## 2.4.24

### Patch Changes

- fix(sdk): serialize authority maps in the order hived hashes them (#1931)

## 2.4.23

### Patch Changes

- fix(sdk): retry ambiguous AI assist failures with the same idempotency key (#1906)

## 2.4.22

### Patch Changes

- SDK: reference a block three behind head so lagging nodes accept transactions (#1901)

## 2.4.21

### Patch Changes

- SDK: Transaction.broadcast fails over when a node times out (#1899)

## 2.4.20

### Patch Changes

- SDK: open memos encrypted by dhive/hive-js with a leading-zero shared secret (#1897)

## 2.4.19

### Patch Changes

- SDK: refuse to sign transactions over Hive's size limit (#1895)

## 2.4.18

### Patch Changes

- fix: YouTube Shorts render 9:16, render-helper memo keyed on body, taken-down posts masked in search (#1880)

## 2.4.17

### Patch Changes

- fix: redact URL secrets from Sentry, open new tabs with noopener, exact-match DMCA posts validator (#1879)

## 2.4.16

### Patch Changes

- Let the curation team review and elect guest curators (#1874)

## 2.4.15

### Patch Changes

- Apply takedowns on the paths that serve posts to machines (#1867)

## 2.4.14

### Patch Changes

- Curation desk: apply to be a guest curator (#1866)

## 2.4.13

### Patch Changes

- Stop untrusted parent metadata reaching replies, imports and pinned posts (#1857)

## 2.4.12

### Patch Changes

- Read the curation signal keys the service actually sends (#1855)

## 2.4.11

### Patch Changes

- fix(sdk): unread notification count uses a placeholder, not initialData (#1852)

## 2.4.10

### Patch Changes

- Let a consumer's bundler drop the SDK it does not use (#1834)

## 2.4.9

### Patch Changes

- Cover a curation thumbnail the detector calls explicit (#1827)

## 2.4.8

### Patch Changes

- Name the nsfw and negative-reputation exclusions, and reword rep_low for its new line (#1823)

## 2.4.7

### Patch Changes

- feat(curation desk): add the roster admin panel (#1810)

## 2.4.6

### Patch Changes

- feat(profile): show rewards/stake (KE) in the account info popover (#1797)

- [#1797](https://github.com/ecency/vision-web/pull/1797) [`b83f037`](https://github.com/ecency/vision-web/commit/b83f037f06161e6f222263decb825c259d34e43b) Thanks [@feruzm](https://github.com/feruzm)! - Add `rewardsToStakeRatio(account)`, the rewards/stake coefficient known on Hive as the KE ratio. `curation_rewards` and `posting_rewards` now come through the full account query, so consumers can compute it without a second RPC.

## 2.4.5

### Patch Changes

- Curation desk: make a post openable and markable on a phone (#1784)

## 2.4.4

### Patch Changes

- Harden comment submission against missing required fields (#1770)

## 2.4.3

### Patch Changes

- Curation desk: reply and Points from the quick view, and a 12 h window (#1755)

## 2.4.2

### Patch Changes

- Curation desk: hand off per curator, and retire the shared team cursor (#1754)

## 2.4.1

### Patch Changes

- Curation desk: keep the curator's place when the queue head moves (#1753)

## 2.4.0

### Minor Changes

- Recommender scorecard, trusted chip and the recommending-well guide chapter (#1734)

## 2.3.100

### Patch Changes

- feat: curation desk (/curation) with on-chain recommendations (#1731)

## 2.3.99

### Patch Changes

- SDK: read received HP delegations from balance-api (#1724)

## 2.3.98

### Patch Changes

- Offer a tag digest by email on tag pages and chips (#1720)

## 2.3.97

### Patch Changes

- Notifications: the tags type for posts carrying a followed hashtag (#1716)

## 2.3.96

### Patch Changes

- @ecency/sdk: favorite tags query options and mutations (#1714)

## 2.3.95

### Patch Changes

- fix(notifications): handle the whole follow family, not just follow (#1708)

## 2.3.94

### Patch Changes

- feat(ai-image): history tab so delivered images are findable after an error (#1688)

## 2.3.93

### Patch Changes

- refactor(newsletter): migrate the web client onto the SDK newsletter module (#1681)

## 2.3.92

### Patch Changes

- feat(sdk): shared newsletter client module for digest subscriptions and sender API (#1677)

## 2.3.91

### Patch Changes

- SDK rpc proxy: a relayed node error does not trip the breaker (#1629)

## 2.3.90

### Patch Changes

- SSR RPC proxy: report rpcProxyStats from the web tier (#1623)

## 2.3.89

### Patch Changes

- SDK: route server-side reads through the vapi RPC cache, with fallback (#1614)

## 2.3.88

### Patch Changes

- fix(sentry): stop the spin claim and the voice list from throwing uncaught (#1526)

## 2.3.87

### Patch Changes

- Move the content moderation rules into the SDK (#1493)

## 2.3.86

### Patch Changes

- fix(sdk): stop recording content activity for edits (#1491)

## 2.3.85

### Patch Changes

- feat: one RC calculation for every surface, priced from the real draft (#1489)

## 2.3.84

### Patch Changes

- feat(sdk): price a comment's RC cost the way the chain does (#1486)

## 2.3.83

### Patch Changes

- fix(sdk): full-size first page for hafah transactions, no initialData seed on notifications (#1427)

## 2.3.82

### Patch Changes

- fix(sdk): stop sending account names the node refuses to parse (#1407)

## 2.3.81

### Patch Changes

- fix(sdk): reach the head of account history and keep the savings fill on its own asset (#1404)

## 2.3.80

### Patch Changes

- fix(sdk): correct account-history pagination and stop dropping requested ops (#1396)

## 2.3.79

### Patch Changes

- quests: refresh after the backend credits an action, and warn on short replies (#1394)

## 2.3.78

### Patch Changes

- SDK: auth.broadcast is not deprecated, and a guard so it is not misread again (#1378)

## 2.3.77

### Patch Changes

- SDK: update useAccountUpdateRecovery to use AuthContextV2 adapter (#1376)

## 2.3.76

### Patch Changes

- Move the search query builder into the SDK (#1353)

## 2.3.75

### Patch Changes

- Reject a successful search body that is not the expected shape (#1351)

## 2.3.74

### Patch Changes

- Give every search query the same error and retry handling (#1348)

## 2.3.73

### Patch Changes

- refactor(sdk): drop the dead hasNextPage page param and stabilise the display select (#1327)

## 2.3.72

### Patch Changes

- fix(sdk): stop ranked-posts pagination at the end of the feed (#1324)

## 2.3.71

### Patch Changes

- fix(sdk): page community subscribers and stop swallowing activity errors (#1293)

## 2.3.70

### Patch Changes

- feat(publish): dictate posts from the editor toolbar (#1286)

## 2.3.69

### Patch Changes

- feat(sdk): transcription hooks and a label for burned points (#1285)

## 2.3.68

### Patch Changes

- feat(sdk): read post tips over GET and align pro-members freshness (#1273)

## 2.3.67

### Patch Changes

- Move the 3Speak beneficiary rule into @ecency/sdk (#1253)

## 2.3.66

### Patch Changes

- Page the full mute list in `getMutedUsersQueryOptions` instead of taking the first 100, and drop its `limit` parameter. The list drives muted-author dimming and comment collapsing, so a truncated one rendered muted accounts as though they were never muted. The parameter also never reached the username-keyed cache entry, so callers requesting different amounts shared one result and mount order decided how much of the list everyone saw. Ships the source fix from #1247, which merged without a release label.

## 2.3.65

### Patch Changes

- fix(sdk): bound query gcTime during SSR at the source (#1246)

## 2.3.64

### Patch Changes

- fix(observer): default to the ecency observer whenever nobody is logged in (#1244)

## 2.3.63

### Patch Changes

- fix(sdk): resolve query client per request instead of per process (#1242)

## 2.3.62

### Patch Changes

- fix(bridge-requests): validate API response as array before resolving posts (#1233)

## 2.3.61

### Patch Changes

- feat(notifications): sync filter tabs and push toggles across all types (#1229)

## 2.3.60

### Patch Changes

- Read the curation hp field instead of the vests alias (#1225)

## 2.3.59

### Patch Changes

- fix(sdk): price engine tokens by held symbol instead of scanning a capped page (#1218)

## 2.3.58

### Patch Changes

- refactor(types): remove the last draft and market-asset casts (#1205)

## 2.3.57

### Patch Changes

- fix(types): correct SDK declarations that understate their payloads (#1189)

## 2.3.56

### Patch Changes

- fix(types): type infinite queries as InfiniteData in SDK factories (#1183)

## 2.3.55

### Patch Changes

- fix(types): make render-helper + wallets typecheck-clean (#1180)

## 2.3.54

### Patch Changes

- ci: add workspace lint gate (pnpm -r lint) + clear last lint errors (#1177)

## 2.3.53

### Patch Changes

- fix: address code-review findings (security, correctness, deps) (#1175)

## 2.3.52

### Patch Changes

- feat(ai-image): recover delivery-pending generations via reused idempotency key (#1173)

## 2.3.51

### Patch Changes

- fix(sdk): prevent unhandled error on mark-notifications-read without auth (#1152)

## 2.3.50

### Patch Changes

- fix(follow-controls): handle null API response for relationships (#1148)

## 2.3.49

### Patch Changes

- Declare the notification image fields on the sdk types (#1143)

## 2.3.48

### Patch Changes

- feat(sdk): send X-Ecency-Client header on search API requests (#1137)

## 2.3.47

### Patch Changes

- fix(accounts): prevent TypeError when RPC returns null for get_accounts (#1132)

## 2.3.46

### Patch Changes

- fix(sdk): handle null RPC response in get-account-full-query-options (#1131)

## 2.3.45

### Patch Changes

- fix(points): handle non-JSON claim response and stop unhandled claim rejections (#1129)

## 2.3.44

### Patch Changes

- fix(sdk): handle RPCError: missing required posting authority in Transaction.broadcast (#1118)

## 2.3.43

### Patch Changes

- docs(sdk): correct module list in README (#1121)

## 2.3.42

### Patch Changes

- chore(sdk,web): remove decommissioned hapi.ecency.com references (#1119)

## 2.3.41

### Patch Changes

- fix(sdk): cross-validate account metadata and never shrink profile merge base (#1115)

## 2.3.40

### Patch Changes

- Support Ecency: beneficiary preference and curation holdback settings (#1111)

## 2.3.39

### Patch Changes

- fix(sdk): skip vote cache update when entry already reflects the vote (#1096)

## 2.3.38

### Patch Changes

- feat(pro): purchasable Ecency Pro membership and profile badge (#1095)

## 2.3.37

### Patch Changes

- Add scheduled posts to the notifications filter menu (#1091)

## 2.3.36

### Patch Changes

- Add scheduled post published notification type (#1089)

## 2.3.35

### Patch Changes

- Streak Freeze: buy UI + SDK (#1081)

## 2.3.34

### Patch Changes

- fix: integer adaptive timeout delay (sdk) + stuck notifications sidebar (ui) (#1070)

## 2.3.33

### Patch Changes

- feat(sdk): adaptive read timeouts + budgeted hedged reads for tail latency (#1069)

## 2.3.32

### Patch Changes

- fix(sdk): drop hapi from restNodes default (+ techcoderx; add syncad) (#1064)

## 2.3.31

### Patch Changes

- Remove SPK Network support (#1063)

## 2.3.30

### Patch Changes

- fix(sdk): keep every pinned entry in ranked community feeds (#1061)

## 2.3.29

### Patch Changes

- feat(sdk): REST-node runtime config, escalating 429 backoff, and getAccountFull round-trip reduction (#1056)

## 2.3.28

### Patch Changes

- feat(waves): Shorts (reels) tab + SDK shorts feed query (#1039)

## 2.3.27

### Patch Changes

- fix: prevent unhandled rejections from missing account and failed post-link lookups (#1038)

## 2.3.26

### Patch Changes

- feat(waves): show tip count + already-tipped state in the waves feed (#1031)

## 2.3.25

### Patch Changes

- fix: restore snippet edit + optimistic wave vote updates (#1016)

## 2.3.24

### Patch Changes

- waves: server-side observer mute filter + author feed param (#1006)

## 2.3.23

### Patch Changes

- waves: single combined cross-container feed (#1004)

## 2.3.22

### Patch Changes

- fix(waves): guard get_discussion so one failed container can't empty the For-you feed (#992)

## 2.3.21

### Patch Changes

- feat: Resource Credits pre-publish check + RC top-up purchase client (#978)

## 2.3.20

### Patch Changes

- fix(sdk): preserve unrelated metadata on account_update2 writes (#976)

## 2.3.19

### Patch Changes

- fix(waves): publish time on custom feeds + tag selection on Following (#974)

## 2.3.18

### Patch Changes

- feat(waves): show payout + correct vote count on waves cards (#971)

## 2.3.17

### Patch Changes

- fix(sdk): classify "missing required active/owner authority" for auth fallback (#967)

## 2.3.16

### Patch Changes

- feat(sdk): label server-side Hive requests with a real User-Agent (#962)

## 2.3.15

### Patch Changes

- fix(entry-stats): date-scope + canonical-path Plausible queries (#943)

## 2.3.14

### Patch Changes

- fix(sdk): adaptive node selection — cold-start order + caller-abort handling (#927)

## 2.3.12

### Patch Changes

- Latency-aware adaptive node selection in hive-tx (#924)

## 2.3.11

### Patch Changes

- Spotlight: guests-only audience (replace auth boolean) (#917)

## 2.3.10

### Patch Changes

- Add Spotlight type and getSpotlightsQueryOptions to @ecency/sdk (#912)

## 2.3.9

### Patch Changes

- Server-side CAPTCHA: Turnstile on free signup (+ web 4.4.0) (#910)

## 2.3.8

### Patch Changes

- test(sdk): cover similar-entries timeout split + fix retry comment (#905)

## 2.3.7

### Patch Changes

- perf(web): bound similar-entries client fetch, lazy comment composer, fix emoji loading (#852)

## 2.3.6

### Patch Changes

- Sequential fallback for parallel 3Speak uploads (#847)

## 2.3.5

### Patch Changes

- Read-next: short SSR timeout for /similar (#844)

## 2.3.4

### Patch Changes

- Read next: Elasticsearch More Like This + SSR prefetch (#841)

## 2.3.3

### Patch Changes

- Leaderboard: badge for completing all daily quests (#839)

## 2.3.1

### Patch Changes

- feat(entry-stats): reload-proof Views (visits) + entry-page avg visit duration (#832)

## 2.3.0

### Minor Changes

- [#830](https://github.com/ecency/vision-next/pull/830) [`0b0c8c6`](https://github.com/ecency/vision-next/commit/0b0c8c6cc1fa8b286fe679f73599ac5cb14eb349) Thanks [@feruzm](https://github.com/feruzm)! - Remove discontinued post-boost operation builders (`buildBoostOp`, `buildBoostOpWithPoints`). The post-boost feature (paying points to get a post upvoted) was discontinued; the backend no longer processes the `ecency_boost` custom_json, so these builders were dead code. Account Boost+ (`buildBoostPlusOp`) and Promote (`buildPromoteOp`) are unaffected.

### Patch Changes

- chore: remove discontinued post-boost operations (#830)

## 2.2.22

### Patch Changes

- fix(keychain): surface real broadcast errors and retry via a known-good node (#823)

## 2.2.20

### Patch Changes

- fix(sdk): broadcast failover for browser errors + similar-entries limit (#817)

## 2.2.19

### Patch Changes

- fix(sdk): widen hive-tx retry budget and deprioritise deathwing in public-nodes (#812)

## 2.2.18

### Patch Changes

- Memo encryption + similar-entries thumbnail/body fix (#805)

## 2.2.17

### Patch Changes

- fix(similar-entries): correct full_posts, merge both sources, render ≥2, pin HiveSense nodes (#804)

## 2.2.16

### Patch Changes

- SEO: stale-preserving guard for posts/authors sitemap + patient RPC (#802)

## 2.2.15

### Patch Changes

- Similar content improved (#794)

## 2.2.14

### Patch Changes

- Render helper fix, Wallet improvements (#793)

## 2.2.13

### Patch Changes

- fix(images): serve images via SNI-resilient i.ecency.com host (#791)

## 2.2.12

### Patch Changes

- Search and key verification fix (#789)

## 2.2.11

### Patch Changes

- Send idempotency_key on AI assist POST (#786)

## 2.2.10

### Patch Changes

- Fix transaction id extraction (#768)

## 2.2.9

### Patch Changes

- Aggragated balance customizing (#767)

## 2.2.8

### Patch Changes

- Pagination fix witness voters (#766)

## 2.2.7

### Patch Changes

- Balance analytics, unified polls (#765)

## 2.2.6

### Patch Changes

- Broadcast mode in SDK (#764)

## 2.2.5

### Patch Changes

- Unify browser extensions (#763)

## 2.2.4

### Patch Changes

- SDK broadcast timeout separated (#762)

## 2.2.3

### Patch Changes

- Separate entry hive on SDK (#761)

## 2.2.0

### Minor Changes

- Unify and improve SDK (#760)

## 2.1.12

### Patch Changes

- Unify and improve SDK (#760)

## 2.1.8

### Patch Changes

- LCP image src set (#755)

## 2.1.7

### Patch Changes

- React 19 upgrade (#751)

## 2.1.6

### Patch Changes

- Waves X embed fix on Decks (#747)

## 2.1.5

### Patch Changes

- Parallelize requests, improve abort logic (#746)

## 2.1.4

### Patch Changes

- Fix refresh token signature stringify (#745)

## 2.1.3

### Patch Changes

- Abort stuck queries (#744)

## 2.1.2

### Patch Changes

- Fix bootstrap (#741)

## 2.1.1

### Patch Changes

- Cache (#740)

## 2.1.0

### Minor Changes

- Hive-tx migration/test (#739)

## 2.0.35

### Patch Changes

- Thumbnail Waves and hivesigner fix (#728)

## 2.0.34

### Patch Changes

- My waves, your waves and keychain mobile login (#723)

## 2.0.33

### Patch Changes

- Real time comment indicator (#720)

## 2.0.32

### Patch Changes

- Manage/add keys improved (#717)

## 2.0.30

### Patch Changes

- Bad actors in SDK (#708)

## 2.0.28

### Patch Changes

- Metamask integration, Signup simplified, Login changes (#705)

## 2.0.27

### Patch Changes

- Search improvements (#703)

## 2.0.25

### Patch Changes

- AI Assists (#700)

## 2.0.24

### Patch Changes

- Fix fragments and sdk (#697)

## 2.0.22

### Patch Changes

- Expiring delegations (#694)
- Improve adapter (#693)

## 2.0.21

### Patch Changes

- Fallback of RPC selection (#692)

## 2.0.20

### Patch Changes

- SDK fix activity (#684)

## 2.0.19

### Patch Changes

- Fix defaults and null case (#683)

## 2.0.18

### Patch Changes

- Image generation (#680)

## 2.0.17

### Patch Changes

- Version bumps (#678)

## 2.0.16

### Patch Changes

- Server fallbacks, image saving (#677)

## 2.0.15

### Patch Changes

- Improve account update and chat cleanup (#676)

## 2.0.14

### Patch Changes

- Query max pages (#675)

## 2.0.13

### Patch Changes

- Better memory optimizations (#674)

## 2.0.12

### Patch Changes

- Fix invalidation (#672)

## 2.0.11

### Patch Changes

- My favorites widget (#670)

## 2.0.10

### Patch Changes

- Fix points transfer (#669)

## 2.0.9

### Patch Changes

- Performance optimizations (#667)

## 2.0.7

### Patch Changes

- Fix assets list (#664)

## 2.0.6

### Patch Changes

- Marking notification, joining community fixes (#663)

## 2.0.5

### Patch Changes

- SDK error catching (#660)

## 2.0.4

### Patch Changes

- Test and edge case fixes (#659)

## 2.0.3

### Patch Changes

- Fix: Friends active data (#656)

## 2.0.2

### Patch Changes

- Wallets simplified, SDK Mutations unified (#653)

## 2.0.1

### Patch Changes

- Fix optimistic replies (#652)
- Optimistic updates (#651)

## 2.0.0

### Major Changes

This is a major release that introduces the Smart Auth Strategy system, significantly improving authentication performance and user experience.

#### Breaking Changes

- **PlatformAdapter.showAuthUpgradeUI return type changed**
  - **Before:** `Promise<'hiveauth' | 'hivesigner' | false>`
  - **After:** `Promise<'hiveauth' | 'hivesigner' | 'key' | false>`
  - **Reason:** Added support for manual key entry option in auth upgrade flow
  - **Migration:** Update `showAuthUpgradeUI` implementations to handle `'key'` return value
  - **Important:** The return type is intentionally limited to the **most common fallback methods**:
    - `'hiveauth'` - QR code + mobile app authentication
    - `'hivesigner'` - OAuth-based authentication
    - `'key'` - Manual key entry (temporary use)
    - `false` - User cancelled
  - **Note:** While `broadcastWithMethod()` supports all auth methods (`'key' | 'hiveauth' | 'hivesigner' | 'keychain' | 'custom'`), the auth upgrade UI intentionally only offers the above subset for better UX. If you need to support additional methods like `'keychain'` or `'custom'` in the upgrade flow:
    1. Update the return type in `PlatformAdapter.showAuthUpgradeUI` (packages/sdk/src/modules/core/types/platform-adapter.ts)
    2. The handler in `broadcastWithMethod()` (packages/sdk/src/modules/core/mutations/use-broadcast-mutation.ts) will automatically support it - no code changes needed there
  - **See:** `showAuthUpgradeUI` in platform-adapter.ts and `broadcastWithMethod()` in use-broadcast-mutation.ts for implementation details

#### New Features

**Smart Auth Strategy**

- Added `getLoginType()` to PlatformAdapter for determining user's actual auth method
- Eliminated blind fallback chains - now uses user's specific auth method directly
- 2-4x performance improvement (no unnecessary auth attempts)
- Predictable behavior with better error messages

**Authority Detection System**

- New `OPERATION_AUTHORITY_MAP` with 61 operations mapped to authority levels
- Automatic detection of `posting` | `active` | `owner` | `memo` requirements
- `getRequiredAuthority(operation)` helper for authority lookup
- `getProposalAuthority(operation)` for content-dependent operations

**Enhanced Platform Adapter**

- Added `hasPostingAuthorization(username)` - Check if ecency.app has posting authority
- Added `showAuthUpgradeUI(authority, operation)` - Prompt user for auth upgrade
- Added `grantPostingAuthority(username)` - Automatically grant posting authority
- Added `getOwnerKey(username)` - Optional owner key retrieval
- Added `getMemoKey(username)` - Optional memo key retrieval

**Operation Builders**

- New `buildAccountUpdateOp()` - Construct account_update operations
- Type-safe operation construction with Authority types

#### Performance Improvements

- **50% reduction in credential fetches** - Eliminated duplicate key/token fetching in fallback chain
- **Pre-fetch optimization** - Keys and tokens fetched once and reused
- **Faster auth upgrades** - No redundant HiveSigner token fetching

#### Bug Fixes

- Fixed missing operations in authority map (5 operations added)
- Fixed empty operations array crash with guard check
- Fixed authority guard for legacy auth to prevent silent failures
- Fixed owner/memo key checks in fallback chain
- Enhanced error pattern matching (now checks both error.error_description and error.message)
- Improved mutation resilience (recordActivity errors won't block cache invalidation)

#### Developer Experience

- Added comprehensive JSDoc documentation for all new methods
- Created mobile broadcast adapter reference implementation
- Established web broadcast adapter pattern
- All 250 tests passing with new features
- Bundle size impact: +1.8KB for major functionality improvement

### Migration Guide

**For Mobile Apps:**

```typescript
// Update your mobile adapter to implement new methods
export function createMobileBroadcastAdapter(): PlatformAdapter {
  return {
    // ... existing methods ...

    // NEW: Add these methods
    getOwnerKey: async (username) => {
      /* implementation */
    },
    getMemoKey: async (username) => {
      /* implementation */
    },
    hasPostingAuthorization: async (username) => {
      /* implementation */
    },
    showAuthUpgradeUI: async (authority, operation) => {
      // Must now return 'hiveauth' | 'hivesigner' | 'key' | false
    },
    grantPostingAuthority: async (username) => {
      /* implementation */
    },
  };
}
```

**For Web Apps:**

```typescript
// Create web adapter following established pattern
import { createWebBroadcastAdapter } from "@/providers/sdk";

// In your mutation hooks
export function useVoteMutation() {
  const { activeUser } = useActiveAccount();
  const adapter = createWebBroadcastAdapter();

  return useVote(activeUser?.username, { adapter });
}
```

---

## 1.5.28

### Patch Changes

- SDK mutation hooks and adapters (#648)

## 1.5.27

### Patch Changes

- Insights fix (#644)

## 1.5.26

### Patch Changes

- Fix insights (#642)

## 1.5.25

### Patch Changes

- Missing methods on SDK (#641)

## 1.5.24

### Patch Changes

- Improve sdk and bug fixes (#639)

## 1.5.23

### Patch Changes

- Version bump (#638)

## 1.5.22

### Patch Changes

- [#635](https://github.com/ecency/vision-next/pull/635) [`de07860`](https://github.com/ecency/vision-next/commit/de0786095e6f51447898d0ec6b0e3e0cc9434c19) Thanks [@feruzm](https://github.com/feruzm)! - External importing and missing sdk (#635)

## 1.5.0

### Breaking changes

- Require caller-supplied access tokens for private API queries and mutations (e.g., drafts, schedules, images, gallery images).
- Update fragments APIs to accept access tokens: `useAddFragment(username, code)`, `useEditFragment(username, fragmentId, code)`, `useRemoveFragment(username, fragmentId, code)`, and `getFragmentsQueryOptions(username, code)`.
- Require access tokens for query options such as `getDraftsQueryOptions`, `getSchedulesQueryOptions`, `getImagesQueryOptions`, and `getGalleryImagesQueryOptions`.
- Require caller-supplied auth data for broadcast helpers instead of reading from SDK storage (e.g., posting key/login type for `broadcastJson` and `useBroadcastMutation`).
