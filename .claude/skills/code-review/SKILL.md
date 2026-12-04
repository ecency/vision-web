---
name: code-review
description: Repo-specific review checklist for this vision-web monorepo. Use when reviewing a diff, PR, branch or changed files under apps/web, apps/self-hosted or packages/*, to check them against this codebase's known traps and CI guards.
argument-hint: [file-or-branch]
---

# Code Review

Traps specific to this repo, each with the guard that proves it where one
exists. General review technique belongs to the built-in reviewer; commands are in CLAUDE.md,
the script audits and their exact flags in `.github/workflows/typecheck.yml`.

Note each changed file's workspace. Run the checks its diff can trip plus the
`typecheck.yml` audits it touches. Read the cited source before flagging: what you
cannot point at is not a finding. Report `[SEVERITY] path:line`, what breaks,
then the fix. Severities: `BUG`, `SECURITY`, `PERF`, `STYLE`, `NITPICK`.

## Checks

**Slim feed wrappers are not interchangeable** (`apps/web/src/core/entries/slim-entry.ts`).
`withSlimPageEntries` takes SINGLE-PAGE builders (`getPostsRankedQueryOptions`,
`getAccountPostsQueryOptions`): it isolates the key, which deck columns
otherwise read for `entry.body`. `withSlimEntries` takes INFINITE builders plus
the promoted feed: its key must stay what the SDK produced, since the feed poll
hand-builds it for a `setQueryData` merge. The audit also covers
`withCardOnlyPageEntries`. Guard: `node scripts/slim-entries-audit.mjs --fail`.

**No server component may reach a `"use client"` module that imports
`@/features/shared` back through that barrel.** Module and barrel then form a
cycle across the client boundary: entering at the barrel reads exports that do
not exist yet so `export *` hands the server component `undefined`. The subtree
renders as nothing at HTTP 200 while `next build` and vitest both pass. Importing
the same component by its own path enters at the module instead and keeps
working, so that is the fix. The directive alone is not the trap: a client
boundary with no cycle server-renders through the barrel fine (`user-avatar`).
Guard: `apps/web/src/specs/app/server-components-avoid-client-barrel.spec.ts`,
which counts direct static and `export *` edges only, so a cycle closed through a
deeper ordinary import is still yours to catch.

**Package code may not read `process`, `Buffer`, `__dirname` or `__filename`.**
Next shims them, Rsbuild does not, so the chunk throws at load and hosted blogs
go blank. A `typeof` test must GOVERN the read; a nearby one does not count.
Guard: `apps/self-hosted/scripts/check-node-globals.mjs`, run by its build.

**Query options**
- Guard a missing param TWICE: `enabled: !!a && !!b` plus an early return in the
  queryFn, since `prefetchQuery` and `fetchQuery` ignore `enabled`. See
  `get-post-query-options.ts`. The SDK's `enabled: false` is a manual-refetch
  query, not the pattern.
- Key source is per workspace, so check against the right one before flagging.
  See the table in the `add-query` skill. `@ecency/sdk` uses `QueryKeys`
  (`packages/sdk/src/modules/core/query-keys.ts`), `@ecency/sdk/wallets` uses its own
  package-local arrays, `apps/web` uses `QueryIdentifiers`
  (`apps/web/src/core/react-query`) or a local constant appended to another
  builder's key. What is worth flagging is a raw array that duplicates a key some
  builder already owns. TanStack hashes keys structurally, so an identical copy hits the
  same cache entry rather than splitting it; the risk is drift, since the copy stops
  matching the moment the builder's key changes.
- Post and feed results pass through `filterDmcaEntry`, which the SDK applies in
  get-post, get-posts-ranked, get-account-posts, get-discussions and
  bridge/requests. A reader that skips it serves takedown-listed content.
- `prefetchQuery` resolves to `undefined` past `SSR_PREFETCH_TIMEOUT_MS`
  (`apps/web/src/core/react-query/query-helpers.ts`), so the server component
  must still render without it.
- An SDK builder's FINITE `gcTime` must bound itself on the server with
  `SERVER_GC_TIME_MS` (`packages/sdk/src/modules/core/config.ts`).
  `Infinity` is exempt: it schedules no gc timer, so it roots nothing; clamping
  it to a finite window would CREATE one. `apps/web` re-clamps finite overrides
  in `makeQueryClient` (`core/react-query/index.ts`, its own `SERVER_GC_TIME`),
  so the builder is where a bad window is worth flagging. Guard:
  `packages/sdk/src/modules/core/server-gc-time.spec.ts`.

**A null `bridge.get_post` is not proof the post is gone.** `getPostQueryOptions`
re-checks through `verifyPostOnAlternateNode`, which accepts a response only when
`author` and `permlink` match the request. Do the same in new RPC readers.

**SDK mutation wrappers** (`apps/web/src/api/sdk-mutations/`) all read
`useActiveUsername()`. Wrappers that broadcast pass `getWebBroadcastAdapter()`,
the shared singleton; those that hit the private API instead (drafts, images,
schedules, notifications) broadcast nothing.

**Icon sizing** is one `size-N` class or a sanctioned slot: `.claude/rules/icons.md` and
`docs/icons.md` carry the rule plus its enforcement. **framer-motion is gone**;
modals use CSS transitions (`apps/web/src/features/ui/modal/index.tsx`). Do not
reintroduce it.

**Tests**
- **A spec for added or fixed behaviour must fail without the change.** Check it: revert
  only the source part of the diff (keep the spec), run the spec and confirm it goes red on
  the assertion it names, then restore. A source file the PR adds cannot be reverted that
  way, since the spec would then fail on its import: replace it with a stub export (a
  component returning `null`, a function returning `undefined`) instead. For a new guard,
  delete just the guard. A spec that stays green only exercises the path where the change
  does nothing: flag it as `BUG`. Restore from a copy of the file, never
  `git checkout -- <file>`, which drops uncommitted work.
- Specs that pin behaviour which already works (a test-only PR, a refactor) are expected
  to stay green and are not a finding.
- The PR body lists each spec path, the command, the assertion that failed before the
  change and the green run after it. A change with no spec repeats the issue's
  `No test-first: <reason>`.
- Placement decides collection. Some workspaces pin `include`, so a misplaced or
  wrongly suffixed file there is silently never run: `apps/web` takes
  `src/specs/**/*.spec.{ts,tsx}` only,
  `packages/ui` and `apps/self-hosted` `src/**/*.test.{ts,tsx}`. sdk and
  render-helper pin no `include`, so vitest's default picks up either suffix
  anywhere; co-located `*.spec.ts` is their convention, not a rule the runner
  enforces.
- One `vi.mock()` per module per spec: vitest keeps the LAST factory, so an
  earlier one's exports vanish and reading them throws `No "x" export is defined
  on the mock`. `setup-any-spec.ts` also mocks partially, so re-mock with
  `importActual` (`.claude/rules/web-testing.md` has the snippet).
- Root `pnpm test` is web only; CI runs `pnpm -r test`. `apps/web` also resolves
  `@ecency/sdk` through the COMMITTED `packages/sdk/dist`, so SDK edits stay
  invisible to web tests until `pnpm build:packages`.

**Strings** go into `en-US.json` only (`.claude/rules/web-app.md`). Nothing enforces that, so it
is yours to catch. A duplicate key is a separate trap: valid JSON whose earlier
value `JSON.parse` silently discards. That one IS guarded, across the locale
files, by `apps/web/src/specs/features/i18n-locale-duplicate-keys.spec.ts`.
