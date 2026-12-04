---
paths:
  - "apps/web/**"
  - "scripts/slim-entries-audit.mjs"
  - "scripts/tailwind-color-audit.mjs"
---

# Web app (`apps/web`)

## @ecency/web - Main Application

**Purpose**: Full-featured Hive web client

**Scope**:
- ✅ All UI components and pages
- ✅ App-specific business logic
- ✅ Feature modules
- ✅ App-specific query wrappers (using both SDK and wallets)
- ✅ State management (Zustand + React Query)

**Dependencies**: `@ecency/sdk`, `@ecency/render-helper`, `@ecency/raidstead` + app-specific libraries

## Main Application Architecture

### Technology Stack

- **Next.js 15** with App Router
- **State Management**: Zustand (global state) + @tanstack/react-query (server state)
- **Styling**: TailwindCSS plus co-located plain `.scss` files (no CSS modules)
- **Editor**: TipTap
- **Forms**: react-hook-form + yup
- **Blockchain**: `@ecency/sdk` (its `/hive` transaction engine), hivesigner
- **Monitoring**: Sentry

### Directory Structure

```
apps/web/src/
├── app/                    # Next.js App Router pages & layouts
│   ├── (dynamicPages)/     # Dynamic routes (profiles, entries)
│   ├── (staticPages)/      # Static pages
│   └── api/                # API routes
├── api/                    # API layer
│   ├── queries/            # App-specific React Query queries (most queries now in SDK)
│   ├── mutations/          # App-specific mutation logic (reply, transfer, etc.)
│   ├── sdk-mutations/      # SDK mutation wrappers
│   └── format-error.ts     # Error formatting utility
├── core/                   # Core infrastructure
│   ├── global-store/       # Zustand global state
│   │   ├── modules/        # State modules (auth, UI, users, etc.)
│   │   └── initialization/ # Client/server initialization
│   ├── react-query/        # React Query configuration
│   └── caches/             # Caching utilities
├── features/               # Feature modules
│   ├── shared/             # Shared feature modules
│   ├── ui/                 # UI component library
│   └── [feature-name]/     # Domain-specific features
├── entities/              # Domain entities/types
├── enums/                 # TypeScript enums
├── utils/                 # Utility functions
├── config/                # Feature flag configuration system
├── routes.ts              # Route definitions
└── middleware.ts          # Next.js middleware
```

### State Management Pattern

**Global State (Zustand)**:
- Located in `src/core/global-store/modules/`
- Separate client/server initialization to support SSR
- Modules: authentication, global, ui, users, notifications, signing-key, config

**Server State (React Query)**:
- Most queries now live in `@ecency/sdk` as query option builders; `src/api/queries/` has app-specific queries only
- SDK mutation wrappers in `src/api/sdk-mutations/`
- App-specific mutation orchestration in `src/api/mutations/`
- `QueryKeys` from `@ecency/sdk` for cache key management
- Separate QueryClient instances for client/server

### Path Aliases

- `@/*` → `src/*`
- `@ui/*` → `src/features/ui/*`

These are configured in:
- `apps/web/tsconfig.json` (TypeScript)
- `apps/web/vitest.config.mts` (Vitest)
- `apps/web/next.config.js` (Webpack)

### Routing Architecture

The app uses Next.js App Router with complex URL rewrites for legacy compatibility:

- Profile pages: `/:author(@.+)/:section`
- Entry pages: `/:category/:author/:permlink`
- Community pages: `/:filter/:community(hive-\d+)`
- Feed pages: `/:filter(hot|created|...)/:tag`

Rewrites are defined in `next.config.js`. Route constants live in `src/routes.ts`.

### Feature Flag System

The `EcencyConfigManager` (`src/config/`) provides:
- Feature flag configuration
- Conditional rendering components
- Environment-based configuration
- Template-based config structure

### API Layer Organization

**API Files**:
Hive and Ecency API reads are `@ecency/sdk` query builders; `apps/web/src/api` holds only web-side code (`queries/`,
`mutations/`, `sdk-mutations/`, `format-error.ts` for user-facing errors, `helper.ts`). A `/private-api/*` 401: see the
`debug` skill.

**Mutation Architecture**:

All blockchain mutations live in `@ecency/sdk` and are wrapped for web use in `apps/web/src/api/sdk-mutations/`. Each wrapper hook:
1. Gets the active username via `useActiveUsername()`
2. Takes the shared web broadcast adapter via `getWebBroadcastAdapter()`
3. Passes both to the SDK mutation hook

```
@ecency/sdk (platform-agnostic mutations)
    ↓ wrapped by
apps/web/src/api/sdk-mutations/ (web-specific hooks)
    ↓ used by
apps/web/src/api/mutations/ (app-specific orchestration: optimistic updates, error handling)
    ↓ used by
Feature components
```

App-specific mutation logic (optimistic cache updates, error handling, multi-step flows) remains in `apps/web/src/api/mutations/`.

**Feed payloads**: feed queries wrap their builders in the wrappers of `apps/web/src/core/entries/slim-entry.ts`
(`withSlimEntries`, `withSlimPageEntries`, `withCardOnlyPageEntries`); which one goes with which builder is in their JSDoc and the header of `scripts/slim-entries-audit.mjs`, which CI runs
with `--fail`.

**Cache Key Management**:
- Use `QueryKeys` from `@ecency/sdk` as the single source of truth
- Legacy `QueryIdentifiers` enum still exists for web-app-only queries (polls, threespeak, market)
- New queries should define keys in SDK's `QueryKeys` when possible

### Authentication & Broadcasting

Auth methods, the broadcast adapter pattern, the smart auth strategy and the auth upgrade
flow are in `.claude/rules/auth-broadcast.md`, which also loads for `packages/sdk/src/**`.

## Important Implementation Notes

### Component Development

- Follow feature-based organization in `src/features/`
- Shared components go in `features/shared/`
- UI primitives go in `features/ui/`
- Avoid unnecessary re-renders (performance-critical app)
- Create tests for new components

### State Management

- Use Zustand for client-side global state
- Use React Query for server state (API data)
- Check `src/core/global-store/modules/` for existing state modules
- Query keys: `QueryKeys` from `@ecency/sdk`; the legacy `QueryIdentifiers` enum only for web-only queries

### Styling

- TailwindCSS is primary styling method
- Dark mode via `class` strategy
- Custom theme in `tailwind.config.ts`
- CI fails on colour classes the Tailwind config cannot build:
  `node scripts/tailwind-color-audit.mjs --self-test && node scripts/tailwind-color-audit.mjs --fail`
- Icon sizing has its own rule, `.claude/rules/icons.md`, enforced by CI in both apps

### Internationalization

- All new strings must be added to `en-US.json` only
- Use i18next for translations
- Translation system in `src/features/i18n/`

## Environment Configuration

Copy `apps/web/.env.template` to `apps/web/.env` and configure:

```bash
HIVESIGNER_CLIENT_ID          # HiveSigner client ID (server-only)
HIVESIGNER_SECRET             # HiveSigner secret (server-only)
NEXT_PUBLIC_APP_BASE          # App base URL
NEXT_PUBLIC_APP_NAME          # App name
NEXT_PUBLIC_APP_TITLE         # App title
NEXT_PUBLIC_APP_DESCRIPTION   # App description
```

See README.md for detailed environment variable documentation.

## Production Build

The production build (it skips ESLint and type checking, `next.config.js`: a green build proves neither):
- Generates UUID-based build IDs
- Enables production browser source maps
- Includes PWA support (8MB cache limit)
- Integrates Sentry for error tracking
- Transpiles workspace packages
- Uses sass-embedded for fast SCSS compilation
