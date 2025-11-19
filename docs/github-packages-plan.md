# Plan: Publish `@sady4850/mcp-contracts` to GitHub Packages

## Goal
Stop relying on `file:../../packages/mcp-contracts` so Railway deployments (which upload only the service directory) can resolve the shared MCP contracts package. Instead, publish `@sady4850/mcp-contracts` to GitHub Packages and consume it like any other dependency.

---

## Phase 1 – Package Prep
1. **Confirm package metadata**
   - Ensure `packages/mcp-contracts/package.json` has correct `name`, `version`, `description`, `main`, `types`, `files` (if needed) and no private paths (`name` is `@sady4850/mcp-contracts`).
   - Add `"publishConfig": { "registry": "https://npm.pkg.github.com" }` so `npm publish` goes to GitHub Packages by default.
2. **Add README / LICENSE**
   - Optional but recommended: short README scoped to the package; inherit repo license or add explicit `LICENSE`.
3. **Build artifacts**
   - Confirm `npm run build` outputs `dist/` and include it via `files` array or `.npmignore`.

## Phase 2 – Auth & Publishing
1. **Create PAT for publishing**
   - In GitHub: generate Personal Access Token with `repo`, `read:packages`, `write:packages`, `delete:packages`.
   - Store locally in `.npmrc` (NOT committed) as:
     ```
     //npm.pkg.github.com/:_authToken=${GITHUB_PACKAGES_TOKEN}
     ```
2. **Publish**
   - From repo root: `cd packages/mcp-contracts && npm publish`.
   - Verify package appears under `https://github.com/orgs/sady4850/packages`.
3. **Document versioning**
   - Decide on semver policy; update `CONTRACTS_VERSION` to match published version.

## Phase 3 – Consumers (LLM Service & MCP Server)
1. **Update dependencies**
   - Replace `"@sady4850/mcp-contracts": "file:../../packages/mcp-contracts"` with `"@sady4850/mcp-contracts": "^X.Y.Z"` in:
     - `src/llm-service/package.json`
     - `src/mcp-server/package.json`
   - Run `yarn install` / `npm install` to refresh lockfiles.
2. **Add npmrc for installs**
   - In each service directory, add `.npmrc` (checked in) with:
     ```
     @sady4850:registry=https://npm.pkg.github.com
     ```
   - Ensure root `.npmrc` (if any) doesn’t conflict.
3. **Update docs**
   - Note in READMEs that installing requires auth token (e.g., export `GITHUB_PACKAGES_TOKEN`/`NPM_TOKEN` before running `yarn install`).

## Phase 4 – Railway Integration
1. **Set env vars**
   - Add `NPM_TOKEN` (GitHub PAT with `read:packages`) to each Railway service.
2. **Configure install step**
   - In Nixpacks, create `.npmrc` dynamically via `echo "//npm.pkg.github.com/:_authToken=$NPM_TOKEN" >> ~/.npmrc` using Railway Variables or Nixpacks hooks.
3. **Test deployment**
   - Trigger deploy; confirm `yarn install --frozen-lockfile` succeeds and package resolves.

## Phase 5 – Maintenance
1. **Publishing workflow**
   - Document in `CLAUDE.md`/`README` how to bump version + publish.
2. **Token rotation**
   - Schedule rotation for PATs used in Railway and local dev.
3. **Optional automation**
   - Add release workflow (GitHub Action) to publish on tagged commits.

---

## Open Questions
1. Should other packages (if any) also move to GitHub Packages for consistency?
2. Do we want automated changelog/release notes for the contracts package?
3. Is there any consumer outside this repo that needs different access instructions?
