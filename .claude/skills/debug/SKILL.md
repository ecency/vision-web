---
name: debug
description: Diagnose a runtime bug in this vision-web app or @ecency/sdk: post shown as deleted, failed broadcast or auth upgrade, stale query, infinite scroll that stops, a private-api 401, SSR memory growth, or an SDK edit with no effect.
argument-hint: [issue-description]
---

# Debug Guide

CLAUDE.md has the commands, `.claude/rules/packages.md` the package boundaries, `.claude/rules/web-app.md` the app architecture; note that root `pnpm test` is web-only and
the `node scripts/*-audit.mjs` checks gate CI without running under it. Below is triage
plus the invariants that break easily.

Query data flows component -> SDK query -> `callRPC`
(`packages/sdk/src/hive-tx/helpers/call.ts`), often through a wrapper in `apps/web/src/api/`
but not always: SDK query options are also spread straight into a component's `useQuery`
(the entry fallback below does that). Mutations do not take that path: a broadcast goes
through `useBroadcastMutation` plus the web broadcast adapter, while a private-API mutation
goes through its own API client. Check the adapter or the operation before blaming
`callRPC`. Read `packages/sdk/src/` rather than `dist/`:
`exports` in `packages/sdk/package.json` points at the build, so an unbuilt SDK edit is
invisible. Most invariants below have a spec; find it before a repro; web specs live under
`apps/web/src/specs/`. A report from
one browser only, or only right after a deploy, is often already handled by the
scripts in `apps/web/public/scripts/`; check those first.

## First: a failing spec that reproduces the bug

Before changing any code, write a spec that fails the way the report does, driven through the real code path with the reporter's real input (not a simplified harness that can drop the cause). Use the triage below to find where. Run it and confirm it fails **for the right reason**: an assertion about the missing behaviour, not an import error, a missing mock or a typo. When the subject file does not exist yet, add a stub export (a component returning `null`, a function returning `undefined`) so the run reaches the assertion. If it passes on the unchanged code, that is not a fix: either the report does not reproduce on current code or the spec misses the reporter's input. Stop, recheck the input, steps and assertion, then report that before writing any fix. The fix is done when that spec goes from red to green and the rest of the suite still passes; keep the spec. A bug that only shows in a real browser or on a live node (layout, CDN, network) may not fit a spec; then record the manual repro steps in the issue and say why there is no spec.

## Post shown as deleted, 404, or spinning

`getPostQueryOptions(author, permlink?, observer = "", num?)`
(`packages/sdk/src/modules/posts/queries/`) calls `callRPC("bridge.get_post", ...)`; on a falsy
response (`if (!response)`) it retries via `verifyPostOnAlternateNode` (`.../modules/bridge/`),
which shuffles nodes through `callWithQuorum(..., 1)` and accepts a result only if `author` and
`permlink` both match. `permlink` is optional: a blank one or the literal `"undefined"` leaves
the query disabled and the queryFn returning `null`. Node list
`apps/web/public/public-nodes.json` is applied by `ConfigManager.setHiveNodes()` in
`apps/web/src/core/sdk-init.ts`.

- Body reading "copyright/fraudulent claim" with an empty title is `filterDmcaEntry`
  (`.../posts/utils/`) hitting `apps/web/public/dmca/*.json`, not a node fault.
- `.../[permlink]/_components/entry-not-found-fallback.tsx` picks the screen: `post_id === 1`
  marks a local optimistic entry; `isVerifying` is
  `!isOptimistic && !hasTransitioned && verifyPollCount < VERIFY_MAX_POLLS`, so the deleted
  screen is held off while those verification polls run. Once `handleSuccess` sets
  `hasTransitioned` a non-optimistic entry falls straight through to `DeletedPostScreen`
  until the `router.refresh()` tree lands. `isError` shows a retry prompt instead of the
  deleted screen. Its own poll key `["entry-chain-poll", ...]` keeps it from clobbering the
  optimistic entry.

Specs: `verify-on-alternate-node.spec.ts`, `get-post-query-options.spec.ts`.

## Broadcast or auth-upgrade failure

`.claude/rules/auth-broadcast.md` covers the auth methods. What bites:

- `AuthorityLevel` and `getRequiredAuthority(ops)` are in
  `packages/sdk/src/modules/operations/authority-map.ts`; `use-broadcast-mutation.ts` only
  imports the type.
- Its HiveSigner shortcut needs `authority === 'posting'` plus
  `adapter.hasPostingAuthorization(username)` plus a `getLoginType()` of
  `key`/`keychain`/`hiveauth`, else the user's own method runs. "HiveSigner was skipped"
  usually means no posting authorization.
- Fallback is gated on `shouldTriggerAuthFallback` (`.../core/errors/chain-errors.ts`), true
  only for `MISSING_AUTHORITY` and `TOKEN_EXPIRED`; everything else rethrows by design.
- `auth-upgrade-dialog.tsx` listens for the `ecency-auth-upgrade` CustomEvent, but the
  dispatch is in the sibling `auth-upgrade-events.ts` (`requestAuthUpgrade()`), reached from
  `showAuthUpgradeUI` in `apps/web/src/providers/sdk/web-broadcast-adapter.ts`. The events
  module keeps a module-level `pendingResolve`, so a second concurrent upgrade resolves the
  first with `false`, cancelling it rather than hanging it.
- Token refresh route: `apps/web/src/app/api/auth-api/hs-token-refresh/route.ts`.
- Error text is web-local: `formatError` from `@/api/format-error`; most call sites take the
  shape `error(...formatError(err))`. It maps chain strings to `chain-error.*` keys, else
  truncates the raw message, so raw text means `handleChainError` lacks a branch. The SDK's
  `parseChainError`/`ErrorType` in that same `chain-errors.ts` is a separate classifier web
  files do not call directly; it reaches web behavior through `shouldTriggerAuthFallback`.

## Stale data, or infinite scroll that stops

`apps/web/src/core/react-query/index.ts` sets an app-wide `staleTime` with
`refetchOnWindowFocus: false` and `refetchOnMount: false`. Most "never updates" reports are
those defaults; opt one query back in with `refetchOnMount: "always"` (see
`features/shared/entry-translate/index.tsx`).

`getNextPageParam` stops on `null` **or** `undefined` (query-core tests
`param == null`), so a stuck list is rarely a null-versus-undefined problem. The real
trap: `initialData` makes `state.data` defined, `shouldLoadOnMount` goes false and page 1
is not fetched under `refetchOnMount: false`, leaving the bottom sentinel as the only
trigger. See
`apps/web/src/app/search/_components/search-comment/index.tsx`.

## A `/private-api/*` call answers 401

Do not assume the user's token. Requests
go through a proxy that validates the signed code and then pipes the upstream
response through unchanged, so a 401 raised by a backend service is
indistinguishable here from a rejected token. Before touching auth code, check
whether other private-API calls succeed for the same session - if notifications
work while one endpoint 401s, the code validated fine and the cause is
server-side on that route. An endpoint failing for *every* user points at a
backend gate rather than anything the client sends.

Also note that not every query surfaces this: a queryFn that reads
`response.json()` without checking `response.ok` swallows a 401 silently, while
one that throws will retry and produce several console errors per page load. A
noisy endpoint and a quiet one can be failing in exactly the same way.

## SSR renderer memory climbs

`apps/web/src/core/react-query/index.ts` again. The server wraps
`client.defaultQueryOptions` to clamp longer per-query `gcTime` down to `SERVER_GC_TIME`: a
pending gc timer is a GC root holding its `Query`, which holds the whole `QueryCache`, so a
single long-lived entry pins that request's cache. `Infinity` is exempt: it schedules no
timer at all. Pinned by `apps/web/src/specs/core/react-query/gc-time.spec.ts`; the SDK-side
`packages/sdk/src/modules/core/server-gc-time.spec.ts` is a different check, over the separate
`SERVER_GC_TIME_MS` in `packages/sdk/src/modules/core/config.ts`.
