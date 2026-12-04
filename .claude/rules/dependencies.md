---
paths:
  - "**/package.json"
  - "pnpm-workspace.yaml"
  - "pnpm-lock.yaml"
  - "apps/self-hosted/hosting/api/package-lock.json"
  - ".nvmrc"
---

# Dependencies and the pnpm workspace

- pnpm 11 (`packageManager` in the root `package.json`) reads workspace settings (`overrides`, `allowBuilds`, ...)
  from `pnpm-workspace.yaml`, not the old `pnpm` field of `package.json`.
- A dependency that ships an install or build script must be reviewed and added to `allowBuilds` in
  `pnpm-workspace.yaml`; `strictDepBuilds` fails the install otherwise.
- Run workspace installs from the root. Node version: `engines` and `.nvmrc` (CI uses `.nvmrc`).
- `apps/self-hosted/hosting/api` is a standalone npm project outside the workspace, with its own lockfile.
