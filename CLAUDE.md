Ecency web client for the Hive blockchain: a pnpm monorepo. `apps/web` (Next.js, `@ecency/web`), `apps/self-hosted`
(blog SPA), and `packages/*`: `@ecency/sdk` (Hive queries and mutations, multi-chain code in its `@ecency/sdk/wallets`
entry), `@ecency/render-helper`, `@ecency/ui`, `@ecency/raidstead` (private). `infra/origin` holds the origin nginx vhosts.

Area rules live in `.claude/rules/` and load for the files they name; procedures are in `.claude/skills/`.

## Commands (from the workspace root)

```bash
pnpm install && pnpm dev                       # web dev server
pnpm test src/specs/path/to/x.spec.tsx         # web specs (path from apps/web); never add `--`: the whole suite runs
pnpm --filter @ecency/sdk test path/to/x.spec.ts
pnpm lint && pnpm typecheck
pnpm build:packages                            # the apps read package dist: rebuild after any packages/ change
```

`.github/workflows/typecheck.yml` also runs script audits that `pnpm test` does not; run them with that file's exact
flags (without `--fail` they only report).

## Rules

- PRs target `develop`; `main` deploys production, never target it. Link the issue; screenshots for UI changes.
- Test first: write the issue's **Acceptance tests** as specs, see them fail on the assertion, then code. The PR body
  lists each spec, the command, the red assertion and the green run, or the issue's `No test-first: <reason>`.
- All Hive mutations live in `@ecency/sdk`, wrapped for the web in `apps/web/src/api/sdk-mutations/`. Query keys: `QueryKeys`
  (legacy `QueryIdentifiers` for web-only ones), no new inline arrays outside `@ecency/sdk/wallets` (`add-query`).
- No version bumps and no labels: the maintainer's version label versions the package and commits its rebuilt dist.
  When to commit `packages/*/dist` yourself: `.claude/rules/packages.md`.
- This repo is public: no server addresses, IPs, thresholds, secrets or traffic numbers in code, comments or PRs.
