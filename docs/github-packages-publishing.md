# GitHub Packages Publishing Guide

These instructions cover Phase 2 of the migration plan: authenticating with GitHub Packages and publishing `@sady4850/mcp-contracts`.

## 1. Create a Personal Access Token
1. Go to **GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens** (classic PAT also works).
2. Generate a token with the following scopes:
   - `repo` (required for private repository access)
   - `read:packages`
   - `write:packages`
   - `delete:packages` (optional, but handy if you need to yank a release)
3. Copy the token value; name it `GITHUB_PACKAGES_TOKEN` locally (used below) and `NPM_TOKEN` for CI/Railway installs later.

## 2. Configure npm/yarn to use the token
The repository now contains a `.npmrc` that points the `@sady4850` scope to GitHub Packages and references an environment variable:

```
@sady4850:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_PACKAGES_TOKEN}
```

Export the token before running npm/yarn commands:

```bash
export GITHUB_PACKAGES_TOKEN=ghp_your_token_here
```

Alternatively, create a local `~/.npmrc` entry with the same contents; just keep the file out of version control.

## 3. Publish the package
From the repo root:

```bash
cd packages/mcp-contracts
yarn install        # first time only
yarn build
npm version patch   # or minor/major per semver
npm publish
```

`publishConfig.registry` already targets `https://npm.pkg.github.com`, so no additional flags are needed. After publishing, verify the new version appears under <https://github.com/orgs/sady4850/packages>.

## 4. Record version / compatibility
- Update `CONTRACTS_VERSION` in `packages/mcp-contracts/src/index.ts` to match the published semver tag.
- Add release notes (optional) in the repo changelog or GitHub release.

## 5. Next steps
- Proceed to Phase 3 of `docs/github-packages-plan.md` to point the consuming services at the published package.
- Store `GITHUB_PACKAGES_TOKEN` (or `NPM_TOKEN`) as Railway variables so deployments can install the private package.
