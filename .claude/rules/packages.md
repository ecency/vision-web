---
paths:
  - "packages/**"
  - ".github/workflows/auto-changeset*.yml"
  - ".github/workflows/packages.yml"
---

# Workspace packages (`packages/*`)

## Boundaries

- Never import wallet or asset code into the SDK main entry (`packages/sdk/src/index.ts`): it ships as the separate
  `@ecency/sdk/wallets` entry so apps without wallets never bundle multi-chain code. Wallet/asset queries and external-chain
  code (BTC, ETH, BNB, SOL transfers included) go in `packages/sdk/src/wallets`; Hive mutations, wallet ones
  included, in the main entry.
- No heavy dependencies in the SDK main entry (it is published for other Hive apps). Wallet-only dependencies are
  fine when only `packages/sdk/src/wallets` imports them.
- No app-specific logic, no circular dependencies between packages.
- No Node globals (`Buffer`, `process`, `__dirname`) in package code that runs in a browser. Next.js shims `Buffer`,
  the self-hosted SPA's Rsbuild does not: a `Buffer.from()` in render-helper broke every hosted blog while
  ecency.com stayed green. Use `TextEncoder`/`Uint8Array`, or guard on `typeof X !== "undefined"`. A package change
  is only proven by building `apps/self-hosted` too.
- The apps read sdk and render-helper (self-hosted also ui) from their `dist`, so rebuild with `pnpm build:packages` before testing
  the web against a change there. `@ecency/raidstead` (private, the game at `apps/web/src/app/raidstead`) is the
  exception: consumed from source (`main` is `src/index.ts`, listed in `transpilePackages`), no build, no `dist`.

## Package Build Strategy

Packages use **dual builds** (tsup) to optimize for different environments:
- **Browser build**: ESM with TypeScript declarations
- **Node build**: ESM + CJS for SSR compatibility

Exports are platform-specific via package.json `exports` field.

## @ecency/sdk - Core Hive SDK

**Purpose**: Hive blockchain queries and mutations

**Scope**:
- ✅ Hive blockchain queries (posts, comments, accounts, communities)
- ✅ Hive blockchain mutations (vote, comment, transfer, delegate, etc.)
- ✅ Hive notifications
- ✅ Core Hive types and interfaces
- ✅ React Query integration for Hive APIs
- ✅ Centralized `QueryKeys` for all cache key management
- ✅ Broadcast adapter pattern for platform-specific auth (web, mobile)
- ✅ Lightweight utilities (no heavy dependencies)

**Entry Points**:
- `@ecency/sdk` - Full SDK with React Query hooks, mutations, and queries
- `@ecency/sdk/hive` - React-free entry point exporting only the transaction engine (signing, RPC, crypto). Use this for server-side tools, CLI scripts, or non-React environments to avoid pulling in React/react-query dependencies.
- `@ecency/sdk/wallets` - Multi-chain wallet and asset code, see the section below.

**Dependencies**: the main entry uses only `@noble/*` and `bs58`, plus the peers hivesigner,
@tanstack/react-query and react. `@scure/*`, `lru-cache` and `remeda` are imported only by the
wallets entry; `@solana/web3.js` and `@wallet-standard/app` are its optional peers.

**Bundle Size**: ~229KB (full) / ~39KB (hive-only)

**Why separate**: This package is published to npm for use by other Hive applications. It must remain focused and lightweight.

## @ecency/sdk/wallets - Multi-chain Wallet Management

**Purpose**: Asset queries and wallet management across multiple blockchains. Lives in
`packages/sdk/src/wallets` and ships as the separate `@ecency/sdk/wallets` entry. The former
standalone `@ecency/wallets` package is deprecated on npm in favour of this entry and no longer
lives in the repo.

**Scope**:
- ✅ Hive assets (HIVE, HBD, Hive Power) — queries and balance display
- ✅ Hive Engine tokens — queries and balance display
- ✅ Points system — queries
- ✅ External blockchains (BTC, ETH, BNB, SOL)
- ✅ Wallet balance/transaction queries
- ✅ Multi-chain key management

**Note**: All blockchain mutations (transfers, delegations, staking, etc.) have been migrated to the `@ecency/sdk` main entry. This entry focuses on queries, balance display, and multi-chain key management.

**Dependencies**: `@scure/*` key derivation, `lru-cache` and `remeda`, plus the optional
peers `@solana/web3.js` and `@wallet-standard/app`.

**Why a separate entry**: the main `@ecency/sdk` entry must never import wallet code, so
apps that only need Hive never bundle it. `packages/sdk/test/build-shape.spec.ts` guards
this, and the node build shares the main entry's config and query client.

## @ecency/render-helper - Markdown Rendering Utilities

**Purpose**: Framework-agnostic markdown and content rendering utilities

**Scope**:
- ✅ Markdown to HTML conversion
- ✅ Content sanitization
- ✅ Post formatting utilities
- ✅ Image proxification
- ✅ Content summarization

**Dependencies**: see its `package.json` (parsing and sanitizing: htmlparser2, remarkable, xss, @xmldom/xmldom)

**Bundle Size**: ~10-12KB

**Why separate**: Framework-agnostic utility library that can be used in any JavaScript environment (browser, Node.js, React Native). Published to npm for reuse by other Hive applications.

## @ecency/ui - Shared UI Component Library

**Purpose**: Shared React UI components used across apps

**Scope**:
- ✅ Reusable React UI components
- ✅ Used by the self-hosted app (`apps/web` does not import it)

**Why separate**: Avoids duplicating UI primitives across multiple apps in the monorepo.

**Private**: not on npm and without a version label, so the label bot never rebuilds it. A change commits its rebuilt
`packages/ui/dist` itself.

## Packages (Vitest)

- `sdk`, `render-helper` and `ui` have their own `vitest.config.ts`; `raidstead` runs Vitest
  with its defaults. Each runs through its `test` script (`vitest run`), and CI runs them all
  with `pnpm -r test`
- Test files are mostly co-located with source code; `packages/sdk/test` and
  `packages/render-helper/test` hold the build-output and repo-level checks

## Versioning, dist and publishing

Never bump versions, add labels or publish by hand. The maintainer puts a version label (`patch:sdk`, `minor:render-helper`,
...) on the PR; `.github/workflows/auto-changeset.yml` then commits the changeset version bump and the rebuilt
`dist` to the PR branch (fork PRs: `auto-changeset-fork-release.yml` pushes to `release/pr-<N>`). A package change
without its label ships nowhere: tell the maintainer which label it needs.

`dist` is tracked. Build it locally as needed but do not stage it, EXCEPT on a branch the label bot already
versioned: the bot runs only on the `labeled` event, so every later change to that package must commit its rebuilt
`dist` in the same commit, or the committed dist the web app resolves is stale (publishing rebuilds from source in
`packages.yml`).
